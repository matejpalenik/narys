import { and, eq } from 'drizzle-orm';
import type {
  ActiveWorkspaceSession,
  WorkspaceAccessStore,
  WorkspaceRole,
} from '@narys/workspace/architecture/application/workspace-access';
import {
  account,
  session,
} from '@narys/workspace/architecture/infrastructure/access/schema-auth-sqlite';
import type { NarysDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import type { GitHubAuthInstance } from './session-better-auth';
import {
  architectureWorkspace,
  workspaceGrant,
  repositoryAccessVerification,
} from '@narys/workspace/architecture/infrastructure/adapters/sqlite/canonical-schema-sqlite';

/** Reads live Better Auth sessions, local workspace roles, and decrypted OAuth access tokens. */
export class BetterAuthWorkspaceAccessStore implements WorkspaceAccessStore {
  constructor(
    private readonly deps: {
      readonly database: NarysDatabase;
      readonly auth: GitHubAuthInstance;
      readonly headers: Headers;
    },
  ) {}

  activeSession(sessionId: string): ActiveWorkspaceSession | undefined {
    const row = this.deps.database
      .select({ id: session.id, userId: session.userId, expiresAt: session.expiresAt })
      .from(session)
      .where(eq(session.id, sessionId))
      .get();
    return row === undefined
      ? undefined
      : { userId: row.userId, expiresAt: row.expiresAt.getTime() };
  }

  localRole(input: {
    readonly workspaceId: string;
    readonly userId: string;
  }): WorkspaceRole | undefined {
    const row = this.deps.database
      .select({ role: workspaceGrant.role })
      .from(workspaceGrant)
      .where(
        and(
          eq(workspaceGrant.workspaceId, input.workspaceId),
          eq(workspaceGrant.userId, input.userId),
        ),
      )
      .get();
    return row?.role === 'maintainer' || row?.role === 'viewer' ? row.role : undefined;
  }

  /** Reports whether setup has already persisted the workspace. */
  workspaceExists(workspaceId: string): boolean {
    return (
      this.deps.database
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, workspaceId))
        .get() !== undefined
    );
  }

  githubAccountId(userId: string): string | undefined {
    return this.deps.database
      .select({ accountId: account.accountId })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .get()?.accountId;
  }

  async accessToken(userId: string): Promise<string | undefined> {
    const linkedAccount = this.deps.database
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .get();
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

  lastVerifiedAt(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
  }): number | undefined {
    return this.deps.database
      .select({ verifiedAt: repositoryAccessVerification.verifiedAt })
      .from(repositoryAccessVerification)
      .where(
        and(
          eq(repositoryAccessVerification.sessionId, input.sessionId),
          eq(repositoryAccessVerification.repositoryId, input.repositoryId),
        ),
      )
      .get()?.verifiedAt;
  }

  rememberVerification(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
    readonly verifiedAt: number;
  }): void {
    this.deps.database
      .insert(repositoryAccessVerification)
      .values({
        sessionId: input.sessionId,
        repositoryId: input.repositoryId,
        verifiedAt: input.verifiedAt,
      })
      .onConflictDoUpdate({
        target: [repositoryAccessVerification.sessionId, repositoryAccessVerification.repositoryId],
        set: { verifiedAt: input.verifiedAt },
      })
      .run();
  }
}
