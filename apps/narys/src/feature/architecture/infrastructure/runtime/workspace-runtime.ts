import 'server-only';

import { Environment, type AppEnvironment } from '@/config/environment';
import { WorkspaceAccess } from '../../application/workspace-access';
import { WorkspaceCommands } from '../../application/workspace-commands';
import { WorkspaceQueries } from '../../application/workspace-queries';
import { BetterAuthWorkspaceAccessStore } from '../access/access-store-better-auth-sqlite';
import { GitHubAuth } from '../access/session-better-auth';
import { SqliteDatabase } from '../adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../adapters/sqlite/read-adapter-sqlite';
import { SqliteWorkspaceRepository } from '../repositories/workspace-repository-sqlite';
import { SqliteWorkspacePublicationWriter } from '../writers/workspace-publication-writer-sqlite';
import { GitHubRepositoryReader, GitHubUserRepositoryAccess } from '../github/github-api';
import { GitHubAppInstallationToken } from '../github/github-app-token';

export type NarysAuth = ReturnType<typeof GitHubAuth.create>;
export interface AuthenticatedWorkspaceUser {
  readonly sessionId: string;
  readonly userId: string;
  readonly expiresAt: number;
}

export interface WorkspaceRequestServices {
  readonly environment: AppEnvironment;
  readonly auth: NarysAuth;
  readonly session: AuthenticatedWorkspaceUser | undefined;
  readonly access: WorkspaceAccess;
  readonly commands: WorkspaceCommands;
  readonly queries: WorkspaceQueries;
  readonly repository: GitHubRepositoryReader;
  readonly workspaceId: string | undefined;
  readonly repositoryId: string | undefined;
  readonly branch: string | undefined;
  readonly targetSaved: boolean;
  readonly usesRepositoryPicker: boolean;
  readonly installationId: string | undefined;
}

let cached:
  | { readonly path: string; readonly database: SqliteDatabase; readonly auth: NarysAuth }
  | undefined;

/** Creates per-request authorization while reusing the process-owned SQLite connection. */
export async function createWorkspaceRequestServices(
  headers: Headers,
): Promise<WorkspaceRequestServices> {
  const environment = Environment.parse(process.env);
  const path = environment.DATABASE_PATH;
  if (cached === undefined || cached.path !== path) {
    cached?.database.close();
    const database = SqliteDatabase.open(path);
    cached = { path, database, auth: GitHubAuth.create({ environment, database: database.db }) };
  }
  const { database, auth } = cached;
  let session: AuthenticatedWorkspaceUser | undefined;
  try {
    const result = await auth.api.getSession({ headers });
    if (result !== null) {
      session = {
        sessionId: result.session.id,
        userId: result.user.id,
        expiresAt: result.session.expiresAt.getTime(),
      };
    }
  } catch {
    session = undefined;
  }

  const accessStore = new BetterAuthWorkspaceAccessStore({ database: database.db, auth, headers });
  const access = new WorkspaceAccess({
    store: accessStore,
    github: new GitHubUserRepositoryAccess(),
    bootstrapGitHubIds: new Set(
      (environment.NARYS_BOOTSTRAP_GITHUB_IDS ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
    now: Date.now,
  });
  const workspaces = new SqliteWorkspaceRepository(database.db);
  const writer = new SqliteWorkspacePublicationWriter(database.db);
  const repository = new GitHubRepositoryReader({
    accessToken: async () =>
      session === undefined ? undefined : accessStore.accessToken(session.userId),
  });
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  const target = workspaceId === undefined ? undefined : workspaces.target(workspaceId);
  const configuredRepository = environment.NARYS_REPOSITORY_ID?.toLowerCase();
  const {
    GITHUB_APP_ID: appId,
    GITHUB_INSTALLATION_ID: installationId,
    GITHUB_APP_PRIVATE_KEY: privateKey,
  } = environment;
  const pickerInstallationId =
    appId !== undefined && privateKey !== undefined ? installationId : undefined;
  return {
    environment,
    auth,
    session,
    access,
    repository,
    workspaceId,
    repositoryId: target?.repositoryId ?? configuredRepository,
    branch:
      target === undefined ? environment.NARYS_REPOSITORY_BRANCH : (target.branch ?? undefined),
    targetSaved: target !== undefined,
    usesRepositoryPicker: configuredRepository === undefined,
    installationId: pickerInstallationId,
    commands: new WorkspaceCommands({
      access,
      workspaces,
      publicationWriter: writer,
      repository,
      branchSource: repository,
      configuredBranch: environment.NARYS_REPOSITORY_BRANCH,
      verifySelection: async (repositoryId, signal) => {
        if (appId === undefined || installationId === undefined || privateKey === undefined)
          return false;
        const choices = await repository.listRepositoryChoices(installationId, signal);
        if (!choices.some((choice) => choice.repositoryId === repositoryId)) return false;
        await new GitHubAppInstallationToken({
          appId,
          installationId,
          privateKey,
          repositoryId,
        }).refresh(signal);
        return true;
      },
    }),
    queries: new WorkspaceQueries({
      access,
      readPort: new SqliteWorkspaceReadAdapter(database.db),
    }),
  };
}

/** Returns the session id only after Better Auth has validated the request cookie. */
export async function getAuthenticatedWorkspaceSession(
  auth: NarysAuth,
  headers: Headers,
): Promise<AuthenticatedWorkspaceUser | undefined> {
  try {
    const result = await auth.api.getSession({ headers });
    return result === null
      ? undefined
      : {
          sessionId: result.session.id,
          userId: result.user.id,
          expiresAt: result.session.expiresAt.getTime(),
        };
  } catch {
    return undefined;
  }
}

/** Exposes the configured, server-only workspace identity for a page or route. */
export function workspaceConfiguration(environment: AppEnvironment): {
  readonly workspaceId?: string;
  readonly repositoryId?: string;
} {
  return {
    ...(environment.NARYS_WORKSPACE_ID === undefined
      ? {}
      : { workspaceId: environment.NARYS_WORKSPACE_ID }),
    ...(environment.NARYS_REPOSITORY_ID === undefined
      ? {}
      : { repositoryId: environment.NARYS_REPOSITORY_ID.toLowerCase() }),
  };
}
