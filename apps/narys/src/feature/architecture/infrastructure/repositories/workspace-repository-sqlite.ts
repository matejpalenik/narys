import { and, eq } from 'drizzle-orm';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import { architecturePublication, architectureWorkspace } from '../adapters/sqlite/schema-sqlite';
import type { LoadedArchitecture, WorkspaceRepository } from '../../application/workspace-ports';
import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';

/** Loads the Architecture Workspace aggregate and persistence version by its stable ID. */
export class SqliteWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly db: NarysDatabase) {}

  /** Returns undefined only when no configured workspace row exists; malformed stored state throws. */
  load(workspaceId: string): LoadedArchitecture | undefined {
    const row = this.db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get();
    if (row === undefined) return undefined;
    const publication =
      row.currentRevision === null
        ? undefined
        : this.db
            .select()
            .from(architecturePublication)
            .where(
              and(
                eq(architecturePublication.workspaceId, workspaceId),
                eq(architecturePublication.revision, row.currentRevision),
              ),
            )
            .get();
    return WorkspacePersistenceMapperSqlite.toLoadedArchitecture(row, publication?.payload);
  }
}
