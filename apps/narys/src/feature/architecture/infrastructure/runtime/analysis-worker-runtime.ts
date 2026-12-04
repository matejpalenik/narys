import OpenAI from 'openai';
import { ExtractionAdmission } from '../../application/extraction-admission';
import { ExtractionBundle } from '../analysis/extraction-bundle';
import { ExtractionVerifier } from '../analysis/extraction-verifier';
import { ManagedCodexAdapter } from '../inference/managed-codex-adapter';
import { SqliteExtractionStore } from '../stores/extraction-store-sqlite';
import { dirname, join, resolve } from 'node:path';
import { WorkerEnvironmentParser, type WorkerEnvironment } from '@/config/worker-environment';
import {
  AnalysisWorker,
  WorkerRunKind,
  type WorkerRunResult,
} from '../../application/analysis-worker';
import {
  RepositoryAnalysis,
  RepositoryExtraction,
  type AnalysisRunReference,
} from '../../application/repository-analysis';
import { LocalExtractionArtifacts } from '../analysis/local-extraction-artifacts';
import { PinnedGitSource } from '../analysis/pinned-git-source';
import { ScipRepositoryIndex } from '../analysis/scip-repository-index';
import { SqliteRepositoryAnalysisStore } from '../stores/repository-analysis-store-sqlite';
import { MergeAnalysisWorker } from '../../application/merge-analysis-worker';
import { IntegrationSourceChecker } from '../analysis/integration-source-checker';
import { GitHubIntegrationHistory } from '../github/github-integration-history';
import { SqliteMergeStore } from '../stores/merge-store-sqlite';
import { SqliteMergePublicationWriter } from '../writers/merge-publication-writer-sqlite';
import type { TanStackAiRoute } from '../inference/tanstack-ai-adapter';
import { TanStackAiAdapter } from '../inference/tanstack-ai-adapter';
import { AstSourceChecker } from '../analysis/ast-checker';
import {
  GitHubAppInstallationToken,
  GitHubRepositoryAccessDenied,
} from '../github/github-app-token';
import { ManagedAttemptFailed } from '../../application/extraction-ports';
import { GitHubRepositoryReader } from '../github/github-api';
import { SqliteAnalysisReadAdapter } from '../adapters/sqlite/analysis-read-adapter-sqlite';
import { SqliteDatabase } from '../adapters/sqlite/database-sqlite';
import { SqliteAnalysisJobs } from '../stores/job-store-sqlite';
import { SqliteWorkspaceRepository } from '../repositories/workspace-repository-sqlite';
import { SqliteWorkspacePublicationWriter } from '../writers/workspace-publication-writer-sqlite';

/** Runs one due private workspace job without a user session. */
export async function runWorkspaceWorkerOnce(
  input: {
    readonly environment?: WorkerEnvironment;
    readonly signal?: AbortSignal;
    readonly now?: number;
  } = {},
): Promise<WorkerRunResult> {
  const environment = input.environment ?? WorkerEnvironmentParser.parse(process.env);
  if (
    environment.GITHUB_APP_ID === undefined ||
    environment.GITHUB_INSTALLATION_ID === undefined ||
    environment.GITHUB_APP_PRIVATE_KEY === undefined
  )
    throw new Error('Private workspace worker credentials are not configured.');

  const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));
  const signal = input.signal ?? new AbortController().signal;
  try {
    const workspaces = new SqliteWorkspaceRepository(database.db);
    const target = workspaces.target(environment.NARYS_WORKSPACE_ID);
    if (target === undefined) return { kind: WorkerRunKind.idle };
    const repositoryId = target.repositoryId;
    const writer = new SqliteWorkspacePublicationWriter(database.db);
    const jobs = new SqliteAnalysisJobs(database.db);
    const installationToken = new GitHubAppInstallationToken({
      appId: environment.GITHUB_APP_ID,
      installationId: environment.GITHUB_INSTALLATION_ID,
      repositoryId,
      privateKey: environment.GITHUB_APP_PRIVATE_KEY,
    });
    if (target.branch !== null) {
      const artifacts = join(
        dirname(resolve(process.cwd(), environment.DATABASE_PATH)),
        'repository-artifacts',
      );
      const artifactStore = new LocalExtractionArtifacts(artifacts);
      const authorizeRun = (run: AnalysisRunReference) => {
        if (
          run.workspaceId !== environment.NARYS_WORKSPACE_ID ||
          run.source.sourceCodeRepository.id !== repositoryId ||
          run.source.branch !== target.branch
        )
          throw new GitHubRepositoryAccessDenied(
            'Assigned repository does not match the saved workspace target.',
          );
      };
      const source = new PinnedGitSource((run, requestSignal) => {
        authorizeRun(run);
        return installationToken.get(requestSignal);
      }, artifactStore);
      const worker = new RepositoryAnalysis({
        source,
        store: new SqliteRepositoryAnalysisStore(database.db),
        indexer: new ScipRepositoryIndex({
          node: environment.NARYS_SCIP_NODE,
          toolDirectory: environment.NARYS_SCIP_TOOL_DIRECTORY,
          artifacts,
          readFile: source.readFile.bind(source),
        }),
      });
      try {
        const run = {
          now: input.now ?? Date.now(),
          signal,
          workspaceId: environment.NARYS_WORKSPACE_ID,
        };
        const index = await worker.runDueWork(run);
        const limit = environment.NARYS_MANAGED_EXTRACTION_LIMIT_CENTS;
        if (index.kind === WorkerRunKind.processed || limit === undefined) return index;
        const {
          OPENAI_API_KEY: apiKey,
          NARYS_MODEL_NAME: model,
          NARYS_MANAGED_EXTRACTION_ROOT: root,
        } = environment;
        if (!apiKey || !model || !root) throw new Error('Managed extraction is not configured.');
        const bundle = await ExtractionBundle.load(root, { source, artifacts: artifactStore });
        const verifier = new ExtractionVerifier(bundle, artifactStore);
        const managed = new ManagedCodexAdapter(
          new OpenAI({
            apiKey,
            baseURL: 'https://api.openai.com/v1',
            maxRetries: 0,
            timeout: 20_000,
          }),
          { model, spendLimitCents: limit },
          {
            bundle: bundle.stage.bind(bundle),
            write: artifactStore.write.bind(artifactStore),
            authorizeSource: async (attempt, signal) => {
              try {
                authorizeRun(attempt.run);
                await installationToken.refresh(signal);
              } catch (error) {
                if (attempt.projectSessionKey && error instanceof GitHubRepositoryAccessDenied)
                  throw new ManagedAttemptFailed('source-access-denied', false);
                throw error;
              }
            },
          },
        );
        return await new RepositoryExtraction({
          registry: bundle.registry,
          artifacts: artifactStore,
          remote: managed,
          store: new SqliteExtractionStore(database.db),
          protocol: new ExtractionAdmission({
            inputs: bundle,
            artifacts: artifactStore,
            verifySelection: verifier.verifySelection.bind(verifier),
            verifyFragment: verifier.verifyFragment.bind(verifier),
          }),
        }).runDueWork(run);
      } finally {
        await source.close();
      }
    }
    const githubOptions = { accessToken: () => installationToken.get(signal) };
    const repository = new GitHubRepositoryReader(githubOptions);
    const history = new GitHubIntegrationHistory(githubOptions);
    const model = new TanStackAiAdapter(modelRoute(environment));
    const worker = new AnalysisWorker({
      workspaces,
      analysisReads: new SqliteAnalysisReadAdapter(database.db),
      publicationWriter: writer,
      jobs,
      repository,
      model,
      sourceChecks: new AstSourceChecker(),
    });
    const run = {
      now: input.now ?? Date.now(),
      signal,
      workspaceId: environment.NARYS_WORKSPACE_ID,
    };
    const initial = await worker.runDueWork(run);
    if (initial.kind === WorkerRunKind.processed) return initial;
    const merges = new MergeAnalysisWorker({
      workspaces,
      model,
      sourceChecks: new IntegrationSourceChecker(),
      operations: new SqliteMergeStore(database.db),
      publicationWriter: new SqliteMergePublicationWriter(database.db),
      repository: {
        discover: history.discover.bind(history),
        readIntegrationAt: repository.readIntegrationAt.bind(repository),
      },
    });
    return await merges.runDueWork(run);
  } finally {
    database.close();
  }
}

function modelRoute(environment: WorkerEnvironment): TanStackAiRoute {
  const model = environment.NARYS_MODEL_NAME;
  if (model === undefined || environment.NARYS_MODEL_PROVIDER === undefined) {
    throw new Error('Private workspace model is not configured.');
  }
  switch (environment.NARYS_MODEL_PROVIDER) {
    case 'openai':
      if (environment.OPENAI_API_KEY === undefined)
        throw new Error('Private workspace model is not configured.');
      return {
        provider: 'openai',
        model,
        apiKey: environment.OPENAI_API_KEY,
        maxOutputTokens: 8_000,
      };
    case 'anthropic':
      if (environment.ANTHROPIC_API_KEY === undefined)
        throw new Error('Private workspace model is not configured.');
      return {
        provider: 'anthropic',
        model,
        apiKey: environment.ANTHROPIC_API_KEY,
        maxOutputTokens: 8_000,
      };
    case 'ollama':
      if (environment.OLLAMA_BASE_URL === undefined)
        throw new Error('Private workspace model is not configured.');
      return {
        provider: 'ollama',
        model,
        baseUrl: environment.OLLAMA_BASE_URL,
        maxOutputTokens: 8_000,
      };
  }
}
