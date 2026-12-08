import { sql } from 'drizzle-orm';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import type { WorkspacePublicationSetting } from '@narys/shared/architecture/application/workspace-publication';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import {
  PostgresDatabase,
  type NarysDatabase,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

/** Reads the current opt-in and changes it only under the current maintainer and generation. */
export class PostgresWorkspacePublication {
  constructor(private readonly db: NarysDatabase) {}

  load(workspaceId: string): Promise<WorkspacePublicationSetting | undefined> {
    return PostgresQuery.first<WorkspacePublicationSetting>(
      this.db,
      sql`
      SELECT repository_id AS "repositoryId", published, publication_generation::float8 AS generation
      FROM architecture_workspace WHERE id = ${workspaceId}`,
    );
  }

  set(grant: AccessGrant, published: boolean, expectedGeneration: number): Promise<boolean> {
    if (grant.role !== 'maintainer') return Promise.resolve(false);
    return PostgresDatabase.transaction(this.db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, grant.workspaceId);
      const current = Date.now();
      if (current >= Math.min(grant.sessionExpiresAt, grant.repositoryVerifiedAt + 60_000))
        return false;
      const actor = await PostgresQuery.first(
        tx,
        sql`
        SELECT 1 FROM "session" s JOIN workspace_grant g ON g.user_id = s.user_id
        WHERE s.id = ${grant.sessionId} AND s.user_id = ${grant.userId}
          AND s.expires_at > ${new Date(current)} AND g.workspace_id = ${grant.workspaceId}
          AND g.role = 'maintainer' FOR SHARE OF s, g`,
      );
      if (actor === undefined) return false;
      const result = await tx.execute(sql`
        UPDATE architecture_workspace SET published = ${published},
          publication_generation = publication_generation + CASE WHEN published = ${published} THEN 0 ELSE 1 END
        WHERE id = ${grant.workspaceId} AND repository_id = ${grant.repositoryId}
          AND publication_generation = ${expectedGeneration}`);
      return result.rowCount === 1;
    });
  }
}
