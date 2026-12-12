import { and, eq, sql } from 'drizzle-orm';
import type {
  ActiveWorkspaceSession,
  WorkspaceAccessStore,
  WorkspaceRole,
} from '@narys/shared/architecture';
import {
  account,
  session,
} from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import {
  PostgresDatabase,
  type NarysDatabase,
  type PostgresDeadline,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import type { GitHubAuthInstance } from './session-better-auth';
import {
  architectureWorkspace,
  workspaceGrant,
  repositoryAccessVerification,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/canonical-schema-postgres';

/** Holds the current credential only for the initiating workspace request. */
export interface WorkspaceReaderCredential {
  readonly userId: string;
  readonly token: string;
  readonly expiresAt: number | undefined;
}

interface WorkspaceReadBudget extends PostgresDeadline {
  charge(resource: 'statements' | 'rows' | 'items', count: number): void;
}

interface CredentialRead {
  readonly database: Pick<NarysDatabase, 'select'>;
  readonly auth: GitHubAuthInstance;
  readonly expiresAfter: number;
}

/** Reads live Better Auth sessions, local workspace roles, and decrypted OAuth access tokens. */
export class BetterAuthWorkspaceAccessStore implements WorkspaceAccessStore {
  readonly #deps: {
    readonly database: NarysDatabase;
    readonly auth: GitHubAuthInstance;
    readonly headers: Headers;
    readonly scoped?: {
      readonly deadline: WorkspaceReadBudget;
      readonly credential: WorkspaceReaderCredential | undefined;
    };
  };

  public constructor(deps: {
    readonly database: NarysDatabase;
    readonly auth: GitHubAuthInstance;
    readonly headers: Headers;
    readonly scoped?: {
      readonly deadline: WorkspaceReadBudget;
      readonly credential: WorkspaceReaderCredential | undefined;
    };
  }) {
    this.#deps = deps;
  }

  public async activeSession(sessionId: string): Promise<ActiveWorkspaceSession | undefined> {
    const [row] = await this.#query((db) =>
      db
        .select({ id: session.id, userId: session.userId, expiresAt: session.expiresAt })
        .from(session)
        .where(eq(session.id, sessionId))
        .limit(1),
    );
    return row === undefined
      ? undefined
      : { userId: row.userId, expiresAt: row.expiresAt.getTime() };
  }

  public async localRole(input: {
    readonly workspaceId: string;
    readonly userId: string;
  }): Promise<WorkspaceRole | undefined> {
    const [row] = await this.#query((db) =>
      db
        .select({ role: workspaceGrant.role })
        .from(workspaceGrant)
        .where(
          and(
            eq(workspaceGrant.workspaceId, input.workspaceId),
            eq(workspaceGrant.userId, input.userId),
          ),
        )
        .limit(1),
    );
    return row?.role === 'maintainer' || row?.role === 'viewer' ? row.role : undefined;
  }

  /** Reports whether setup has already persisted the workspace. */
  public async workspaceExists(workspaceId: string): Promise<boolean> {
    const [row] = await this.#query((db) =>
      db
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, workspaceId))
        .limit(1),
    );
    return row !== undefined;
  }

  public async githubAccountId(userId: string): Promise<string | undefined> {
    const [row] = await this.#query((db) =>
      db
        .select({ accountId: account.accountId })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
        .limit(1),
    );
    return row?.accountId;
  }

  public async accessToken(userId: string): Promise<string | undefined> {
    if (this.#deps.scoped !== undefined) {
      const { credential } = this.#deps.scoped;
      return credential?.userId === userId &&
        (credential.expiresAt === undefined || credential.expiresAt > Date.now())
        ? credential.token
        : undefined;
    }
    return (await this.credential(userId))?.token;
  }

  /** Obtains a credential and can require enough lifetime to avoid an in-scope refresh. */
  public async credential(
    userId: string,
    scopedRead?: CredentialRead,
  ): Promise<WorkspaceReaderCredential | undefined> {
    const [linkedAccount] = await (scopedRead?.database ?? this.#deps.database)
      .select({ id: account.id, expiresAt: account.accessTokenExpiresAt })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .limit(1);
    if (linkedAccount === undefined) return undefined;
    if (
      scopedRead !== undefined &&
      linkedAccount.expiresAt !== null &&
      linkedAccount.expiresAt.getTime() <= scopedRead.expiresAfter
    )
      return undefined;
    try {
      const result = await (scopedRead?.auth ?? this.#deps.auth).api.getAccessToken({
        headers: this.#deps.headers,
        body: { accountId: linkedAccount.id },
      });
      return result.accessToken
        ? { userId, token: result.accessToken, expiresAt: result.accessTokenExpiresAt?.getTime() }
        : undefined;
    } catch {
      return undefined;
    }
  }

  public async lastVerifiedAt(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
  }): Promise<number | undefined> {
    const [row] = await this.#query((db) =>
      db
        .select({ verifiedAt: repositoryAccessVerification.verifiedAt })
        .from(repositoryAccessVerification)
        .where(
          and(
            eq(repositoryAccessVerification.sessionId, input.sessionId),
            eq(repositoryAccessVerification.repositoryId, input.repositoryId),
          ),
        )
        .limit(1),
    );
    return row?.verifiedAt;
  }

  public async rememberVerification(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
    readonly verifiedAt: number;
  }): Promise<void> {
    await this.#query((db) =>
      db
        .insert(repositoryAccessVerification)
        .values({
          sessionId: input.sessionId,
          repositoryId: input.repositoryId,
          verifiedAt: input.verifiedAt,
        })
        .onConflictDoUpdate({
          target: [
            repositoryAccessVerification.sessionId,
            repositoryAccessVerification.repositoryId,
          ],
          set: {
            verifiedAt: sql`greatest(${repositoryAccessVerification.verifiedAt}, ${input.verifiedAt})`,
          },
        }),
    );
  }

  async #query<Value>(
    operation: (executor: Pick<NarysDatabase, 'select' | 'insert'>) => PromiseLike<Value>,
  ): Promise<Value> {
    const { database, scoped } = this.#deps;
    if (scoped === undefined) return await operation(database);
    scoped.deadline.charge('statements', 1);
    scoped.deadline.charge('rows', 1);
    scoped.deadline.charge('items', 1);
    return await PostgresDatabase.boundedTransaction(
      database,
      scoped.deadline,
      async (transaction) => await operation(transaction),
    );
  }
}
