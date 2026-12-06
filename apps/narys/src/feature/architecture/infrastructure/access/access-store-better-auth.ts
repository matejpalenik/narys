import { and, eq, sql } from 'drizzle-orm';
import type {
  ActiveWorkspaceSession,
  WorkspaceAccessStore,
  WorkspaceRole,
} from '@narys/shared/architecture/application/workspace-access';
import {
  account,
  session,
} from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import type { NarysDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import type { GitHubAuthInstance } from './session-better-auth';
import {
  architectureWorkspace,
  workspaceGrant,
  repositoryAccessVerification,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/canonical-schema-postgres';

/** Reads live Better Auth sessions, local workspace roles, and decrypted OAuth access tokens. */
export class BetterAuthWorkspaceAccessStore implements WorkspaceAccessStore {
  constructor(
    private readonly deps: {
      readonly database: NarysDatabase;
      readonly auth: GitHubAuthInstance;
      readonly headers: Headers;
    },
  ) {}

  async activeSession(sessionId: string): Promise<ActiveWorkspaceSession | undefined> {
    const [row] = await this.deps.database
      .select({ id: session.id, userId: session.userId, expiresAt: session.expiresAt })
      .from(session)
      .where(eq(session.id, sessionId))
      .limit(1);
    return row === undefined
      ? undefined
      : { userId: row.userId, expiresAt: row.expiresAt.getTime() };
  }

  async localRole(input: {
    readonly workspaceId: string;
    readonly userId: string;
  }): Promise<WorkspaceRole | undefined> {
    const [row] = await this.deps.database
      .select({ role: workspaceGrant.role })
      .from(workspaceGrant)
      .where(
        and(
          eq(workspaceGrant.workspaceId, input.workspaceId),
          eq(workspaceGrant.userId, input.userId),
        ),
      )
      .limit(1);
    return row?.role === 'maintainer' || row?.role === 'viewer' ? row.role : undefined;
  }

  /** Reports whether setup has already persisted the workspace. */
  async workspaceExists(workspaceId: string): Promise<boolean> {
    const [row] = await this.deps.database
      .select({ id: architectureWorkspace.id })
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .limit(1);
    return row !== undefined;
  }

  async githubAccountId(userId: string): Promise<string | undefined> {
    const [row] = await this.deps.database
      .select({ accountId: account.accountId })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .limit(1);
    return row?.accountId;
  }

  async accessToken(userId: string): Promise<string | undefined> {
    const [linkedAccount] = await this.deps.database
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .limit(1);
    if (linkedAccount === undefined) return undefined;
    try {
      const result = await this.deps.auth.api.getAccessToken({
        headers: this.deps.headers,
        body: { accountId: linkedAccount.id },
      });
      return result.accessToken || undefined;
    } catch {
      return undefined;
    }
  }

  async lastVerifiedAt(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
  }): Promise<number | undefined> {
    const [row] = await this.deps.database
      .select({ verifiedAt: repositoryAccessVerification.verifiedAt })
      .from(repositoryAccessVerification)
      .where(
        and(
          eq(repositoryAccessVerification.sessionId, input.sessionId),
          eq(repositoryAccessVerification.repositoryId, input.repositoryId),
        ),
      )
      .limit(1);
    return row?.verifiedAt;
  }

  async rememberVerification(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
    readonly verifiedAt: number;
  }): Promise<void> {
    await this.deps.database
      .insert(repositoryAccessVerification)
      .values({
        sessionId: input.sessionId,
        repositoryId: input.repositoryId,
        verifiedAt: input.verifiedAt,
      })
      .onConflictDoUpdate({
        target: [repositoryAccessVerification.sessionId, repositoryAccessVerification.repositoryId],
        set: {
          verifiedAt: sql`greatest(${repositoryAccessVerification.verifiedAt}, ${input.verifiedAt})`,
        },
      });
  }
}
