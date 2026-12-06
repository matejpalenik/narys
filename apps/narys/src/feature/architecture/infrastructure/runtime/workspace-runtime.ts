import 'server-only';

import { dirname, join } from 'node:path';
import { Environment, type AppEnvironment } from '@/config/environment';
import { SirWorkspaceReads } from '@/feature/semantic-model/application/projection/sir-workspace-reads';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import {
  WorkspaceAccess,
  type AccessGrant,
} from '@narys/workspace/architecture/application/workspace-access';
import type { PinnedFilesPage, PinnedFilesRequest } from '../../repository-files-contract';
import { ConfigureCanonicalWorkspace } from '../../application/configure-canonical-workspace';
import { BetterAuthWorkspaceAccessStore } from '../access/access-store-better-auth-sqlite';
import { GitHubAuth } from '../access/session-better-auth';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceConfiguration } from '../repositories/workspace-configuration-sqlite';
import {
  GitHubRepositoryReader,
  GitHubUserRepositoryAccess,
} from '@narys/workspace/architecture/infrastructure/github/github-api';
import { GitHubAppInstallationToken } from '@narys/workspace/architecture/infrastructure/github/github-app-token';
import { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PinnedInventoryFiles } from '../analysis/pinned-inventory-files';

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
  readonly commands: ConfigureCanonicalWorkspace;
  readonly repository: GitHubRepositoryReader;
  readonly canonicalReads: SirWorkspaceReads;
  readonly canonicalWire: ProjectionWire;
  readonly files: (
    grant: AccessGrant,
    input: PinnedFilesRequest,
  ) => Promise<PinnedFilesPage | undefined>;
  readonly workspaceId: string | undefined;
  readonly repositoryId: string | undefined;
  readonly branch: string | undefined;
  readonly targetSaved: boolean;
  readonly usesRepositoryPicker: boolean;
  readonly installationId: string | undefined;
}

let cached:
  | {
      readonly path: string;
      readonly database: SqliteDatabase;
      readonly auth: NarysAuth;
      readonly canonicalReads: SirWorkspaceReads;
      readonly canonicalWire: ProjectionWire;
      readonly files: WorkspaceRequestServices['files'];
    }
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
    const canonicalWire = new ProjectionWire();
    const snapshots = new SqliteSirStore(database.db, new SirSnapshotSchema());
    const inventories = new PinnedInventoryFiles(
      new LocalExtractionArtifacts(join(dirname(path), 'repository-artifacts')),
      environment.BETTER_AUTH_SECRET,
    );
    const canonicalReads = new SirWorkspaceReads(
      canonicalWire,
      snapshots,
      environment.BETTER_AUTH_SECRET,
      ({ workspaceId, repositoryId }, commit) =>
        inventories.projectionInventory({ workspaceId, repositoryId, commit }),
    );
    cached = {
      path,
      database,
      auth: GitHubAuth.create({ environment, database: database.db }),
      canonicalWire,
      canonicalReads,
      files: (grant, input) => {
        const { workspaceId, repositoryId } = grant;
        const commit = snapshots.filesRevision(workspaceId, repositoryId, input.snapshotId);
        return commit === undefined
          ? Promise.resolve(undefined)
          : inventories.page({ workspaceId, repositoryId, commit }, input);
      },
    };
  }
  const { database, auth, canonicalReads, canonicalWire, files } = cached;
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
  const workspaces = new SqliteWorkspaceConfiguration(database.db);
  const repository = new GitHubRepositoryReader({
    accessToken: async () =>
      session === undefined ? undefined : accessStore.accessToken(session.userId),
  });
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  const target = workspaceId === undefined ? undefined : workspaces.load(workspaceId);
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
    canonicalReads,
    canonicalWire,
    files,
    workspaceId,
    repositoryId: target?.repositoryId ?? configuredRepository,
    branch:
      target === undefined
        ? environment.NARYS_REPOSITORY_BRANCH
        : (target.trackedBranch ?? undefined),
    targetSaved: target !== undefined,
    usesRepositoryPicker: configuredRepository === undefined,
    installationId: pickerInstallationId,
    commands: new ConfigureCanonicalWorkspace({
      access,
      workspaces,
      branchSource: repository,
      configuredBranch: environment.NARYS_REPOSITORY_BRANCH,
      defaultRepositoryBranch: repository.defaultBranch.bind(repository),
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
