import OpenAI from 'openai';
import { resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import {
  WorkerEnvironmentParser,
  type WorkerEnvironment,
} from '../../../../config/worker-environment';
import { ManagedSemanticSession } from '../../../semantic-model/infrastructure/inference/managed-semantic-session';
import { PostgresSirJobs } from '../../../semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { CanonicalAnalysisRunner } from '../../application/canonical-analysis-runner';
import { WorkerRunKind, type WorkerRunResult } from '../../application/worker-result';
import type { AnalysisRunReference } from '@narys/shared/architecture/application/repository-analysis-contract';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { architectureWorkspace } from '@narys/shared/architecture/infrastructure/adapters/postgres/canonical-schema-postgres';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PinnedGitSource } from '../analysis/pinned-git-source';
import { CanonicalExtractionComponents } from '../analysis/canonical-extraction-components';
import {
  GitHubAppInstallationToken,
  GitHubRepositoryAccessDenied,
} from '@narys/shared/architecture/infrastructure/github/github-app-token';
import { GitHubIntegrationHistory } from '../github/github-integration-history';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';

/** Runs one canonical workspace operation without an interactive user session. */
export async function runWorkspaceWorkerOnce(
  input: {
    readonly environment?: WorkerEnvironment;
    readonly database?: PostgresDatabase;
    readonly signal?: AbortSignal;
    readonly now?: number;
  } = {},
): Promise<WorkerRunResult> {
  const environment = input.environment ?? WorkerEnvironmentParser.parse(process.env);
  const database = input.database ?? PostgresDatabase.open(environment.DATABASE_URL);
  const signal = input.signal ?? new AbortController().signal;
  const now = input.now ?? Date.now();
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  try {
    if (input.database === undefined) await database.verify();
    const db = database.db;
    const [target] = await db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .limit(1);
    if (target === undefined || target.selectedPath !== '.') return { kind: WorkerRunKind.idle };
    const {
      OPENAI_API_KEY: apiKey,
      NARYS_MODEL_NAME: model,
      NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: spendLimitCents,
      NARYS_MANAGED_EXTRACTION_ROOT: root,
      NARYS_JENA_BIN: jena,
    } = environment;
    const installation = new GitHubAppInstallationToken({
      appId: environment.GITHUB_APP_ID,
      installationId: environment.GITHUB_INSTALLATION_ID,
      repositoryId: target.repositoryId,
      privateKey: environment.GITHUB_APP_PRIVATE_KEY,
    });
    const schema = new SirSnapshotSchema();
    const snapshots = new PostgresSirStore(db, schema);
    const jobs = new PostgresSirJobs(db, snapshots);
    await jobs.synchronize(
      { id: workspaceId, repository: target.repositoryId, revision: target.initialRevision },
      now,
    );
    if (await jobs.compareNext(workspaceId)) return { kind: WorkerRunKind.processed };
    const job = await jobs.claim(workspaceId, now);
    if (job === undefined) {
      if ((await jobs.snapshot(workspaceId, target.initialRevision)) === undefined)
        return { kind: WorkerRunKind.idle };
      const merges = new PostgresIntegrationDiscoveryStore(db);
      const scan = await merges.claimScan(workspaceId, now);
      if (scan === undefined) return { kind: WorkerRunKind.idle };
      try {
        const discovery = await new GitHubIntegrationHistory({
          accessToken: () => installation.refresh(signal),
        }).discover(scan, signal);
        await merges.finishScan(scan, discovery, Date.now());
      } catch {
        await merges.failScan(scan, Date.now());
      }
      return { kind: WorkerRunKind.processed };
    }
    const artifacts = new LocalExtractionArtifacts(
      resolve(environment.NARYS_REPOSITORY_ARTIFACTS_DIR),
    );
    const branch = target.trackedBranch ?? 'HEAD';
    const authorize = async (run: AnalysisRunReference, requestSignal: AbortSignal) => {
      const [saved] = await db
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(
          and(
            eq(architectureWorkspace.id, workspaceId),
            eq(architectureWorkspace.repositoryId, target.repositoryId),
          ),
        )
        .limit(1);
      if (
        saved === undefined ||
        run.workspaceId !== saved.id ||
        run.source.sourceCodeRepository.id !== target.repositoryId ||
        run.source.branch !== branch ||
        run.source.commit !== job.revision
      )
        throw new GitHubRepositoryAccessDenied(
          'Canonical job does not match the saved workspace target.',
        );
      await installation.refresh(requestSignal);
    };
    const source = new PinnedGitSource(async (run, requestSignal) => {
      await authorize(run, requestSignal);
      return installation.get(requestSignal);
    }, artifacts);
    const run: AnalysisRunReference = {
      workspaceId,
      runId: `${workspaceId}/${job.revision}`,
      source: {
        branch,
        commit: job.revision,
        sourceCodeRepository: {
          id: target.repositoryId,
          owner: target.repositoryOwner,
          name: target.repositoryName,
          url: target.repositoryUrl,
        },
      },
    };
    try {
      const components = await CanonicalExtractionComponents.load(root);
      await new CanonicalAnalysisRunner({
        ...components.admission({ jena, schema }),
        source,
        authorize,
        accessDenied: (error) => error instanceof GitHubRepositoryAccessDenied,
        persistenceUnavailable: PostgresDatabase.retryable,
        jobs,
        model,
        investigation: components.investigation(source),
        artifacts,
        sessions: ManagedSemanticSession.connect(apiKey, { model, spendLimitCents }),
      }).advance(job, run, signal);
    } catch (error) {
      // A connection can fail after commit. Let the next lease recover the durable outcome.
      if (PostgresDatabase.retryable(error)) throw error;
      if (
        signal.aborted ||
        error instanceof OpenAI.APIConnectionError ||
        (error instanceof OpenAI.APIError && (error.status === 429 || (error.status ?? 0) >= 500))
      ) {
        await jobs.defer(job, null, Date.now());
      } else {
        await jobs.fail(
          job,
          error instanceof GitHubRepositoryAccessDenied
            ? 'source-access-denied'
            : 'canonical-analysis-failed',
          Date.now(),
        );
      }
    } finally {
      await source.close();
    }
    return { kind: WorkerRunKind.processed };
  } finally {
    if (input.database === undefined) await database.close();
  }
}
