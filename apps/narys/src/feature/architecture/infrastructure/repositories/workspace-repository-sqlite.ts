import { and, eq } from 'drizzle-orm';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import {
  architecturePublication,
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryMapPublication,
} from '../adapters/sqlite/schema-sqlite';
import type { LoadedArchitecture, WorkspaceRepository } from '../../application/workspace-ports';
import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';

/** Loads the Architecture Workspace aggregate and persistence version by its stable ID. */
export class SqliteWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly db: NarysDatabase) {}

  /** Reads the saved GitHub target without loading an architecture publication. */
  target(
    workspaceId: string,
  ): { readonly repositoryId: string; readonly branch: string | null } | undefined {
    return this.db
      .select({
        repositoryId: architectureWorkspace.repositoryId,
        branch: architectureWorkspace.trackedBranch,
      })
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get();
  }

  /** Returns undefined only when no configured workspace row exists; malformed stored state throws. */
  load(workspaceId: string): LoadedArchitecture | undefined {
    const row = this.db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get();
    if (row === undefined) return undefined;
    const revision = row.currentRevision;
    if (revision === null)
      return WorkspacePersistenceMapperSqlite.toLoadedArchitecture(row, undefined);
    const publication =
      row.trackedBranch === null
        ? this.db
            .select()
            .from(architecturePublication)
            .where(
              and(
                eq(architecturePublication.workspaceId, workspaceId),
                eq(architecturePublication.revision, revision),
              ),
            )
            .get()
        : this.db
            .select({ payload: repositoryMapPublication.payload })
            .from(repositoryAnalysisRun)
            .innerJoin(
              repositoryExtraction,
              eq(repositoryExtraction.runId, repositoryAnalysisRun.id),
            )
            .innerJoin(
              repositoryMapPublication,
              and(
                eq(repositoryMapPublication.id, repositoryExtraction.publicationId),
                eq(repositoryMapPublication.runId, repositoryAnalysisRun.id),
                eq(repositoryMapPublication.commit, repositoryAnalysisRun.commit),
              ),
            )
            .where(
              and(
                eq(repositoryAnalysisRun.workspaceId, workspaceId),
                eq(repositoryAnalysisRun.commit, revision),
              ),
            )
            .get();
    return WorkspacePersistenceMapperSqlite.toLoadedArchitecture(row, publication?.payload);
  }
}
