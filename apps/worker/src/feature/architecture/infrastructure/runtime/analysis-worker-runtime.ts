import OpenAI from 'openai';
import { resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { WorkerEnvironment } from '../../../../config/worker-environment';
import { JenaSirOntology } from '../../../semantic-model/infrastructure/ontology/jena-sir-ontology';
import { TypeScriptBodyCache } from '../../../semantic-model/infrastructure/analysis/typescript-body-cache';
import { ManagedSemanticSession } from '../../../semantic-model/infrastructure/inference/managed-semantic-session';
import { PostgresSirJobs } from '../../../semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirDraftSchema } from '@narys/semantic-model/infrastructure/serialization/sir-draft-schema';
import { CanonicalAnalysisRunner } from '../../application/canonical-analysis-runner';
import { WorkerRunKind, type WorkerRunResult } from '../../application/worker-result';
import type { AnalysisRunReference } from '@narys/shared/architecture';
import {
  PostgresDatabase,
  type NarysDatabase,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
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

/** Wires one claimed operation into the canonical workspace worker. */
export class WorkspaceWorker {
  readonly #environment: WorkerEnvironment;
  readonly #db: NarysDatabase;
  #validationScope: { readonly repository: string } | undefined;
  readonly #schema = new SirDraftSchema();
  readonly #bodyCache: TypeScriptBodyCache;

  public constructor(environment: WorkerEnvironment, db: NarysDatabase) {
    this.#environment = environment;
    this.#bodyCache = new TypeScriptBodyCache(undefined, {
      assembly: environment.NARYS_SIR_ASSEMBLY_CACHE === 'on',
    });
    this.#db = db;
  }

  /** Release any retained validation data when this worker or its authorization ends. */
  public close(): void {
    if (this.#validationScope) JenaSirOntology.release(this.#validationScope);
    this.#validationScope = undefined;
  }

  /** Processes due workspace work using the database owned by the worker process. */
  public async runOnce(signal: AbortSignal): Promise<WorkerRunResult> {
    const environment = this.#environment;
    const db = this.#db;
    const now = Date.now();
    const workspaceId = environment.NARYS_WORKSPACE_ID;
    const [target] = await db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .limit(1);
    if (target === undefined || target.selectedPath !== '.') {
      this.close();
      return { kind: WorkerRunKind.idle };
    }
    if (this.#validationScope?.repository !== target.repositoryId) this.close();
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
    const schema = this.#schema;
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
      if (!this.#validationScope)
        this.#validationScope = Object.freeze({ repository: target.repositoryId });
      await new CanonicalAnalysisRunner({
        ...components.admission({
          jena,
          signal,
          schema,
          bodyCache: this.#bodyCache,
          validationScope: this.#validationScope,
        }),
        source,
        authorize,
        accessDenied: (error) => {
          if (!(error instanceof GitHubRepositoryAccessDenied)) return false;
          this.close();
          return true;
        },
        persistenceUnavailable: PostgresDatabase.retryable,
        jobs,
        model,
        investigation: components.investigation(source),
        artifacts,
        sessions: ManagedSemanticSession.connect(apiKey, { model, spendLimitCents }),
      }).advance(job, run, signal);
    } catch (error) {
      this.close();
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
  }
}
