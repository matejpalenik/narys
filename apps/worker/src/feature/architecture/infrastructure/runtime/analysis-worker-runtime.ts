import OpenAI from 'openai';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import {
  WorkerEnvironmentParser,
  type WorkerEnvironment,
} from '../../../../config/worker-environment';
import { TypeScriptSirAnalysis } from '../../../semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { ManagedSemanticSession } from '../../../semantic-model/infrastructure/inference/managed-semantic-session';
import { JenaSirOntology } from '../../../semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../semantic-model/infrastructure/ontology/pinned-ontology-release';
import { SqliteSirJobs } from '../../../semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { CanonicalAnalysisRunner } from '../../application/canonical-analysis-runner';
import { WorkerRunKind, type WorkerRunResult } from '../../application/worker-result';
import type { AnalysisRunReference } from '@narys/workspace/architecture/application/repository-analysis-contract';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { architectureWorkspace } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/canonical-schema-sqlite';
import { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PinnedGitSource } from '../analysis/pinned-git-source';
import { PinnedRepositoryInvestigation } from '../analysis/pinned-repository-investigation';
import {
  GitHubAppInstallationToken,
  GitHubRepositoryAccessDenied,
} from '@narys/workspace/architecture/infrastructure/github/github-app-token';
import { GitHubIntegrationHistory } from '../github/github-integration-history';
import { SqliteIntegrationDiscoveryStore } from '@narys/workspace/architecture/infrastructure/stores/integration-discovery-sqlite';

/** Runs one canonical workspace operation without an interactive user session. */
export async function runWorkspaceWorkerOnce(
  input: {
    readonly environment?: WorkerEnvironment;
    readonly signal?: AbortSignal;
    readonly now?: number;
  } = {},
): Promise<WorkerRunResult> {
  const environment = input.environment ?? WorkerEnvironmentParser.parse(process.env);
  const path = resolve(process.cwd(), environment.DATABASE_PATH);
  const database = SqliteDatabase.open(path);
  const signal = input.signal ?? new AbortController().signal;
  const now = input.now ?? Date.now();
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  try {
    const db = database.db;
    const target = db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get();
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
    const snapshots = new SqliteSirStore(db, schema);
    const jobs = new SqliteSirJobs(db, snapshots);
    jobs.synchronize(
      { id: workspaceId, repository: target.repositoryId, revision: target.initialRevision },
      now,
    );
    if (jobs.compareNext(workspaceId)) return { kind: WorkerRunKind.processed };
    const job = jobs.claim(workspaceId, now);
    if (job === undefined) {
      if (jobs.snapshot(workspaceId, target.initialRevision) === undefined)
        return { kind: WorkerRunKind.idle };
      const merges = new SqliteIntegrationDiscoveryStore(db);
      const scan = merges.claimScan(workspaceId, now);
      if (scan === undefined) return { kind: WorkerRunKind.idle };
      try {
        const discovery = await new GitHubIntegrationHistory({
          accessToken: () => installation.refresh(signal),
        }).discover(scan, signal);
        merges.finishScan(scan, discovery, Date.now());
      } catch {
        merges.failScan(scan, Date.now());
      }
      return { kind: WorkerRunKind.processed };
    }
    const artifacts = new LocalExtractionArtifacts(join(dirname(path), 'repository-artifacts'));
    const branch = target.trackedBranch ?? 'HEAD';
    const authorize = async (run: AnalysisRunReference, requestSignal: AbortSignal) => {
      const saved = db
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(
          and(
            eq(architectureWorkspace.id, workspaceId),
            eq(architectureWorkspace.repositoryId, target.repositoryId),
          ),
        )
        .get();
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
      const ontologyRoot = dirname(
        createRequire(import.meta.url).resolve('@narys/ontology/federation.json'),
      );
      const release = await PinnedOntologyRelease.load(ontologyRoot);
      await new CanonicalAnalysisRunner({
        source,
        authorize,
        accessDenied: (error) => error instanceof GitHubRepositoryAccessDenied,
        jobs,
        model,
        investigable: release.investigation,
        investigation: new PinnedRepositoryInvestigation(root, source, release),
        artifacts,
        structure: (origin, files, startedAt, inventoryPaths) =>
          new TypeScriptSirAnalysis().extract({
            origin,
            startedAt,
            inventoryPaths,
            files: [...files].map(([path, bytes]) => ({ path, bytes })),
          }),
        workflowEvidence: (origin, source) => new TypeScriptSqlHandoffs(origin, source),
        validate: (candidate) => {
          schema.payload(candidate);
        },
        sessions: new ManagedSemanticSession(
          new OpenAI({
            apiKey,
            maxRetries: 0,
          }),
          { model, spendLimitCents },
        ),
        ontology: new JenaSirOntology(jena, ontologyRoot, release.admission),
      }).advance(job, run, signal);
    } catch (error) {
      if (
        signal.aborted ||
        error instanceof OpenAI.APIConnectionError ||
        (error instanceof OpenAI.APIError && (error.status === 429 || (error.status ?? 0) >= 500))
      ) {
        jobs.defer(job, null, Date.now());
      } else {
        jobs.fail(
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
    database.close();
  }
}
