import type {
  AnalysisContext,
  AnalysisLease,
  AnalysisReadPort,
} from '../../../application/workspace-ports';
import { SqliteWorkspaceRepository } from '../../repositories/workspace-repository-sqlite';
import type { NarysDatabase } from './database-sqlite';

/** Reads only the workspace identity and pinned area required by a leased worker. */
export class SqliteAnalysisReadAdapter implements AnalysisReadPort {
  private readonly workspaces: SqliteWorkspaceRepository;

  constructor(private readonly db: NarysDatabase) {
    this.workspaces = new SqliteWorkspaceRepository(db);
  }

  /** Rejects a job whose repository, path, or revision no longer matches the configured aggregate. */
  loadWorkspace(lease: AnalysisLease): AnalysisContext | undefined {
    const loaded = this.workspaces.load(lease.workspaceId);
    if (loaded === undefined) return undefined;
    const state = loaded.aggregate.state;
    if (
      state.repositoryId !== lease.repositoryId ||
      state.path !== lease.path ||
      state.initialRevision !== lease.revision
    )
      return undefined;
    return {
      aggregate: loaded.aggregate,
      version: loaded.version,
      repository: {
        id: state.repositoryId,
        owner: state.repositoryOwner,
        name: state.repositoryName,
        url: state.repositoryUrl,
      },
    };
  }
}
