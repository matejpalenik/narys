import { and, eq } from 'drizzle-orm';
import type { WorkspaceReadPort } from '../../../application/workspace-ports';
import type { WorkspaceQuery, WorkspaceReadResult } from '../../../view-contract';
import type { StartingMap } from '../../../domain/observations';
import { architecturePublication } from './schema-sqlite';
import type { NarysDatabase } from './database-sqlite';
import { SqliteWorkspaceRepository } from '../../repositories/workspace-repository-sqlite';
import { WorkspacePersistenceMapperSqlite } from '../../mappers/workspace-persistence-mapper-sqlite';

function unavailable(): WorkspaceReadResult {
  return { map: { status: 'unavailable' }, observation: { kind: 'unavailable' } };
}

function asMapView(map: StartingMap | undefined, path: string) {
  if (map === undefined) return { status: 'building' as const, path };
  return {
    status: 'published' as const,
    path: map.path,
    commit: map.commit,
    scopes: map.scopes,
    elements: map.elements.map(({ id, scopeId, name, evidenceClaimId }) => ({
      id,
      scopeId,
      name,
      evidenceClaimId,
    })),
    relationships: map.relationships.map(
      ({ id, scopeId, sourceElementId, targetElementId, kind, evidenceClaimId }) => ({
        id,
        scopeId,
        sourceElementId,
        targetElementId,
        kind,
        evidenceClaimId,
      }),
    ),
    observations: map.observations.map(({ id, status }) => ({ id, status })),
  };
}

/** Projects only authorized starting-map summaries or exact revision-bound observations. */
export class SqliteWorkspaceReadAdapter implements WorkspaceReadPort {
  private readonly workspaces: SqliteWorkspaceRepository;

  constructor(private readonly db: NarysDatabase) {
    this.workspaces = new SqliteWorkspaceRepository(db);
  }

  /** Resolves evidence only when workspace, selected scope, claim and commit all match. */
  read(input: {
    readonly workspaceId: string;
    readonly query: WorkspaceQuery;
  }): WorkspaceReadResult {
    const loaded = this.workspaces.load(input.workspaceId);
    if (loaded === undefined) return unavailable();
    const map = asMapView(loaded.aggregate.currentMap, loaded.aggregate.state.path);
    const query = input.query;
    if (query.kind === 'summary') return { map };

    const publication = this.db
      .select()
      .from(architecturePublication)
      .where(
        and(
          eq(architecturePublication.workspaceId, input.workspaceId),
          eq(architecturePublication.revision, query.context.commit),
        ),
      )
      .get();
    if (publication === undefined) return { map, observation: { kind: 'unavailable' } };
    const revisionMap = WorkspacePersistenceMapperSqlite.decodeStartingMap(publication.payload);
    if (
      revisionMap.workspaceId !== input.workspaceId ||
      revisionMap.commit !== query.context.commit
    ) {
      return { map, observation: { kind: 'unavailable' } };
    }
    const observation = revisionMap.observations.find(
      (item) => item.id === query.target.id && item.scopeId === query.scopeId,
    );
    if (observation === undefined) return { map, observation: { kind: 'unavailable' } };
    if (observation.status === 'unconfirmed') {
      const { id, scopeId, title, description, status, uncertainty } = observation;
      return { map, observation: { id, scopeId, title, description, status, uncertainty } };
    }
    const evidence = observation.evidence;
    if (
      evidence === undefined ||
      evidence.workspaceId !== input.workspaceId ||
      evidence.scopeId !== query.scopeId ||
      evidence.claimId !== observation.id ||
      evidence.revision !== query.context.commit
    )
      return { map, observation: { kind: 'unavailable' } };
    return { map, observation };
  }
}
