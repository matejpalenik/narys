import 'server-only';

import { resolve } from 'node:path';
import { WorkerEnvironmentParser, type WorkerEnvironment } from '@/config/worker-environment';
import { AnalysisWorker, type WorkerRunResult } from '../../application/analysis-worker';
import type { TanStackAiRoute } from '../inference/tanstack-ai-adapter';
import { TanStackAiAdapter } from '../inference/tanstack-ai-adapter';
import { AstSourceChecker } from '../analysis/ast-checker';
import { GitHubAppInstallationToken } from '../github/github-app-token';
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
  const repositoryId = environment.NARYS_REPOSITORY_ID?.toLowerCase();
  if (
    repositoryId === undefined ||
    environment.GITHUB_APP_ID === undefined ||
    environment.GITHUB_INSTALLATION_ID === undefined ||
    environment.GITHUB_APP_PRIVATE_KEY === undefined
  )
    throw new Error('Private workspace worker credentials are not configured.');

  const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));
  const signal = input.signal ?? new AbortController().signal;
  try {
    const workspaces = new SqliteWorkspaceRepository(database.db);
    const writer = new SqliteWorkspacePublicationWriter(database.db);
    const jobs = new SqliteAnalysisJobs(database.db);
    const installationToken = new GitHubAppInstallationToken({
      appId: environment.GITHUB_APP_ID,
      installationId: environment.GITHUB_INSTALLATION_ID,
      repositoryId,
      privateKey: environment.GITHUB_APP_PRIVATE_KEY,
    });
    const repository = new GitHubRepositoryReader({
      accessToken: () => installationToken.get(signal),
    });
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
    return await worker.runDueWork({
      now: input.now ?? Date.now(),
      signal,
      workspaceId: environment.NARYS_WORKSPACE_ID,
    });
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
