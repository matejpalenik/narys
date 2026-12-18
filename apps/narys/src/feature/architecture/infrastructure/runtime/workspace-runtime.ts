import 'server-only';

import { resolve } from 'node:path';
import { Environment, type AppEnvironment } from '@/config/environment';
import type { WorkspaceReadServices } from '@/feature/semantic-model';
import { SirWorkspaceReads } from '@/feature/semantic-model/application/projection/sir-workspace-reads';
import { PostgresStructureReads } from '@/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { WorkspaceAccess, WorkspacePublication } from '@narys/shared/architecture';

import { ConfigureCanonicalWorkspace } from '../../application/configure-canonical-workspace';
import { BetterAuthWorkspaceAccessStore } from '../access/access-store-better-auth';
import { GitHubAuth } from '../access/session-better-auth';
import { appDatabase } from './app-database';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresWorkspaceConfiguration } from '../repositories/workspace-configuration-postgres';
import {
  GitHubRepositoryReader,
  GitHubUserRepositoryAccess,
  GitHubPublicRepository,
} from '@narys/shared/architecture/infrastructure/github/github-api';
import { GitHubAppInstallationToken } from '@narys/shared/architecture/infrastructure/github/github-app-token';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PinnedInventoryFiles } from '../analysis/pinned-inventory-files';
import { PostgresWorkspacePublication } from '../repositories/workspace-publication-postgres';

export type NarysAuth = ReturnType<typeof GitHubAuth.create>;
export interface AuthenticatedWorkspaceUser {
  readonly sessionId: string;
  readonly userId: string;
  readonly expiresAt: number;
}

export interface WorkspaceRequestServices extends WorkspaceReadServices {
  readonly environment: AppEnvironment;
  readonly auth: NarysAuth;
  readonly session: AuthenticatedWorkspaceUser | undefined;
  readonly access: WorkspaceAccess;
  readonly commands: ConfigureCanonicalWorkspace;
  readonly repository: GitHubRepositoryReader;
  readonly canonicalReads: SirWorkspaceReads;
  readonly canonicalWire: ProjectionWire;
  readonly publication: WorkspacePublication;
  readonly publicationSettings: PostgresWorkspacePublication;
  readonly branch: string | undefined;
  readonly initialRevision: string | undefined;
  readonly usesRepositoryPicker: boolean;
  readonly installationId: string | undefined;
}

class WorkspaceRuntime {
  static #shared:
    | {
        readonly auth: NarysAuth;
        readonly canonicalReads: SirWorkspaceReads;
        readonly canonicalWire: ProjectionWire;
        readonly files: WorkspaceRequestServices['files'];
        readonly publication: WorkspacePublication;
        readonly publicationSettings: PostgresWorkspacePublication;
        readonly publicRepository: GitHubPublicRepository;
      }
    | undefined;

  private constructor() {}

  /** Creates per-request authorization while reusing the process-owned PostgreSQL pool. */
  public static async forRequest(this: void, headers: Headers): Promise<WorkspaceRequestServices> {
    const environment = Environment.parse(process.env);
    const { db } = appDatabase(environment.DATABASE_URL);
    if (WorkspaceRuntime.#shared === undefined) {
      const canonicalWire = new ProjectionWire();
      const schema = new SirSnapshotSchema();
      const snapshots = new PostgresSirStore(db, schema);
      const structure =
        environment.NARYS_SCOPED_STRUCTURE_READS === 'pilot'
          ? new PostgresStructureReads(db, schema)
          : undefined;
      await structure?.requireReadPrivileges();
      const inventories = new PinnedInventoryFiles(
        new LocalExtractionArtifacts(resolve(environment.NARYS_REPOSITORY_ARTIFACTS_DIR)),
        environment.BETTER_AUTH_SECRET,
      );
      const canonicalReads = new SirWorkspaceReads(
        canonicalWire,
        snapshots,
        environment.BETTER_AUTH_SECRET,
        ({ workspaceId, repositoryId }, commit, control) =>
          inventories.projectionInventory({ workspaceId, repositoryId, commit }, control),
        structure,
      );
      const publicationSettings = new PostgresWorkspacePublication(db);
      const publicRepository = new GitHubPublicRepository();
      const publication = new WorkspacePublication({
        load: (workspaceId) => publicationSettings.load(workspaceId),
        verify: (repositoryId, signal) => publicRepository.verify(repositoryId, signal),
        now: Date.now,
      });
      WorkspaceRuntime.#shared = {
        auth: GitHubAuth.create({ environment, database: db }),
        canonicalWire,
        canonicalReads,
        publication,
        publicationSettings,
        publicRepository,
        files: async (grant, input) => {
          const { workspaceId, repositoryId } = grant;
          const commit = await snapshots.filesRevision(workspaceId, repositoryId, input.snapshotId);
          return commit === undefined
            ? undefined
            : inventories.page({ workspaceId, repositoryId, commit }, input);
        },
      };
    }
    const {
      auth,
      canonicalReads,
      canonicalWire,
      files,
      publication,
      publicationSettings,
      publicRepository,
    } = WorkspaceRuntime.#shared;
    const session = await WorkspaceRuntime.session(auth, headers);

    const accessStore = new BetterAuthWorkspaceAccessStore({ database: db, auth, headers });
    const bootstrapGitHubIds = new Set(
      (environment.NARYS_BOOTSTRAP_GITHUB_IDS ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    );
    const github = new GitHubUserRepositoryAccess();
    const forStore = (store: BetterAuthWorkspaceAccessStore) =>
      new WorkspaceAccess({ store, github, bootstrapGitHubIds, now: Date.now });
    const access = forStore(accessStore);
    const workspaces = new PostgresWorkspaceConfiguration(db);
    const repository = new GitHubRepositoryReader({
      accessToken: async () =>
        session === undefined ? undefined : accessStore.accessToken(session.userId),
    });
    const workspaceId = environment.NARYS_WORKSPACE_ID;
    const target = workspaceId === undefined ? undefined : await workspaces.load(workspaceId);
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
      publication,
      publicationSettings,
      prepareScopedWorkspace: async (grant, control) => {
        if ('publicationGeneration' in grant) {
          return {
            authorize: async (repositoryId, work) => {
              work.charge('statements', 2);
              work.charge('rows', 2);
              const allowed = await publication.authorize(
                grant.workspaceId,
                grant.repositoryId,
                work.signal,
                grant.publicationGeneration,
                repositoryId,
              );
              return allowed.kind === 'public' ? allowed.validUntil : undefined;
            },
            readEvidenceAt: (input, maxBytes) => publicRepository.readEvidenceAt(input, maxBytes),
          };
        }
        // The pinned Better Auth path reads the linked account, session and token.
        control.charge('statements', 4);
        control.charge('rows', 4);
        const credential = await PostgresDatabase.boundedTransaction(
          db,
          control,
          async (transaction) =>
            await accessStore.credential(grant.userId, {
              database: transaction,
              auth: GitHubAuth.create({ environment, database: transaction }),
              expiresAfter: Date.now() + Math.ceil(control.deadlineAtMs - performance.now()) + 5000,
            }),
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
        const token = () =>
          credential !== undefined &&
          (credential.expiresAt === undefined || credential.expiresAt > Date.now())
            ? credential.token
            : undefined;
        const scopedRepository = new GitHubRepositoryReader({
          accessToken: () => Promise.resolve(token()),
        });
        return {
          authorize: async (repositoryId, control) => {
            const scopedStore = new BetterAuthWorkspaceAccessStore({
              database: db,
              auth,
              headers,
              scoped: { deadline: control, credential },
            });
            try {
              const current = await forStore(scopedStore).authorize({
                workspaceId: grant.workspaceId,
                sessionId: grant.sessionId,
                repositoryId,
                permission: 'read',
                signal: control.signal,
              });
              return current.kind === 'allow' &&
                current.grant.userId === grant.userId &&
                current.grant.repositoryId === repositoryId
                ? WorkspaceAccess.validUntil(current.grant)
                : undefined;
            } catch {
              return undefined;
            }
          },
          readEvidenceAt: async (input, maxBytes) =>
            token() === undefined
              ? undefined
              : await scopedRepository.readEvidenceAt(input, maxBytes),
        };
      },
      files,
      workspaceId,
      repositoryId: target?.repositoryId ?? configuredRepository,
      branch:
        target === undefined
          ? environment.NARYS_REPOSITORY_BRANCH
          : (target.trackedBranch ?? undefined),
      targetSaved: target !== undefined,
      initialRevision: target?.initialRevision,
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
  public static async session(
    this: void,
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
}

export const createWorkspaceRequestServices = WorkspaceRuntime.forRequest;
export const getAuthenticatedWorkspaceSession = WorkspaceRuntime.session;
