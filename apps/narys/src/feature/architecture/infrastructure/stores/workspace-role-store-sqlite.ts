import { and, eq } from 'drizzle-orm';
import type { WorkspaceRole } from '@narys/workspace/architecture/application/workspace-access';
import { account } from '@narys/workspace/architecture/infrastructure/access/schema-auth-sqlite';
import type { NarysDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  workspaceGrant,
} from '@narys/workspace/architecture/infrastructure/adapters/sqlite/canonical-schema-sqlite';

/** Identifies an existing GitHub-linked account and the role the local operator wants to set. */
export interface ChangeWorkspaceRole {
  readonly workspaceId: string;
  readonly githubAccountId: string;
  readonly role: WorkspaceRole | 'none';
}

/** Grants or revokes a workspace role by the immutable GitHub account ID. */
export class SqliteWorkspaceRoles {
  constructor(private readonly db: NarysDatabase) {}

  /** Applies the requested role only after the account and workspace exist locally. */
  change(input: ChangeWorkspaceRole): 'saved' | 'unknown-account' | 'unknown-workspace' {
    return this.db.transaction((transaction) => {
      const workspace = transaction
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, input.workspaceId))
        .get();
      if (workspace === undefined) return 'unknown-workspace';
      const linked = transaction
        .select({ userId: account.userId })
        .from(account)
        .where(and(eq(account.providerId, 'github'), eq(account.accountId, input.githubAccountId)))
        .get();
      if (linked === undefined) return 'unknown-account';
      const grant = { workspaceId: input.workspaceId, userId: linked.userId };
      if (input.role === 'none') {
        transaction
          .delete(workspaceGrant)
          .where(
            and(
              eq(workspaceGrant.workspaceId, grant.workspaceId),
              eq(workspaceGrant.userId, grant.userId),
            ),
          )
          .run();
      } else {
        transaction
          .insert(workspaceGrant)
          .values({ ...grant, role: input.role, createdAt: Date.now() })
          .onConflictDoUpdate({
            target: [workspaceGrant.workspaceId, workspaceGrant.userId],
            set: { role: input.role },
          })
          .run();
      }
      return 'saved';
    });
  }
}
