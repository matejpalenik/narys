import { and, eq } from 'drizzle-orm';
import type { WorkspaceRole } from '@narys/shared/architecture';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { account } from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import {
  PostgresDatabase,
  type NarysDatabase,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import {
  architectureWorkspace,
  workspaceGrant,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/canonical-schema-postgres';

/** Identifies an existing GitHub-linked account and the role the local operator wants to set. */
export interface ChangeWorkspaceRole {
  readonly workspaceId: string;
  readonly githubAccountId: string;
  readonly role: WorkspaceRole | 'none';
}

/** Grants or revokes a workspace role by the immutable GitHub account ID. */
export class PostgresWorkspaceRoles {
  readonly #db: NarysDatabase;

  public constructor(db: NarysDatabase) {
    this.#db = db;
  }

  /** Applies the requested role only after the account and workspace exist locally. */
  public async change(
    input: ChangeWorkspaceRole,
  ): Promise<'saved' | 'unknown-account' | 'unknown-workspace'> {
    return PostgresDatabase.transaction(this.#db, async (transaction) => {
      await PostgresQuery.lockWorkspace(transaction, input.workspaceId);
      const [workspace] = await transaction
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, input.workspaceId))
        .limit(1);
      if (workspace === undefined) return 'unknown-workspace';
      const [linked] = await transaction
        .select({ userId: account.userId })
        .from(account)
        .where(and(eq(account.providerId, 'github'), eq(account.accountId, input.githubAccountId)))
        .limit(1);
      if (linked === undefined) return 'unknown-account';
      const grant = { workspaceId: input.workspaceId, userId: linked.userId };
      if (input.role === 'none') {
        await transaction
          .delete(workspaceGrant)
          .where(
            and(
              eq(workspaceGrant.workspaceId, grant.workspaceId),
              eq(workspaceGrant.userId, grant.userId),
            ),
          );
      } else {
        await transaction
          .insert(workspaceGrant)
          .values({ ...grant, role: input.role, createdAt: Date.now() })
          .onConflictDoUpdate({
            target: [workspaceGrant.workspaceId, workspaceGrant.userId],
            set: { role: input.role },
          });
      }
      return 'saved';
    });
  }
}
