import { and, eq, gt } from 'drizzle-orm';
import type {
  ReadAuthorizedWorkspaceView,
  WorkspaceReadPort,
} from '../../../application/workspace-ports';
import type { WorkspaceQuery, WorkspaceReadResult } from '../../../view-contract';
import { RepositoryPath } from '../../../domain/identity';
import type { StartingMap } from '../../../domain/observations';
import { architecturePublication, architectureWorkspace, workspaceGrant } from './schema-sqlite';
import type { NarysDatabase } from './database-sqlite';
import { session } from '../../access/schema-auth-sqlite';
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
    elements: map.elements.map(({ id, scopeId, name, kind, evidenceClaimId }) => ({
      id,
      scopeId,
      name,
      kind,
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
  constructor(private readonly db: NarysDatabase) {}

  /** Looks up only the repository identity needed to authorize the request. */
  repositoryForAccess(workspaceId: string): string | undefined {
    return this.db
      .select({ repositoryId: architectureWorkspace.repositoryId })
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get()?.repositoryId;
  }

  /** Rechecks session, role and workspace before reading the selected revision in one snapshot. */
  read({ access, query }: ReadAuthorizedWorkspaceView): WorkspaceReadResult | undefined {
    return this.db.transaction((transaction) => {
      const now = Date.now();
      if (access.sessionExpiresAt <= now || now - access.repositoryVerifiedAt >= 60_000)
        return undefined;
      const active = transaction
        .select({ id: session.id })
        .from(session)
        .where(
          and(
            eq(session.id, access.sessionId),
            eq(session.userId, access.userId),
            gt(session.expiresAt, new Date(now)),
          ),
        )
        .get();
      if (active === undefined) return undefined;
      const workspace = transaction
        .select()
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, access.workspaceId))
        .get();
      if (workspace === undefined) return access.bootstrapMaintainer ? unavailable() : undefined;
      if (workspace.repositoryId !== access.repositoryId) return undefined;
      const localGrant = transaction
        .select({ role: workspaceGrant.role })
        .from(workspaceGrant)
        .where(
          and(
            eq(workspaceGrant.workspaceId, access.workspaceId),
            eq(workspaceGrant.userId, access.userId),
          ),
        )
        .get();
      if (localGrant?.role !== access.role) return undefined;
      return this.readProjection(transaction, workspace, query);
    });
  }

  private readProjection(
    snapshot: Pick<NarysDatabase, 'select'>,
    workspace: typeof architectureWorkspace.$inferSelect,
    query: WorkspaceQuery,
  ): WorkspaceReadResult {
    const workspaceId = workspace.id;
    const readRevision = (commit: string) => {
      const row = snapshot
        .select({ payload: architecturePublication.payload })
        .from(architecturePublication)
        .where(
          and(
            eq(architecturePublication.workspaceId, workspaceId),
            eq(architecturePublication.revision, commit),
          ),
        )
        .get();
      if (row === undefined) return undefined;
      const value = WorkspacePersistenceMapperSqlite.decodeStartingMap(row.payload);
      return value.workspaceId === workspaceId &&
        value.repositoryId === workspace.repositoryId &&
        value.path === workspace.selectedPath &&
        value.commit === commit
        ? value
        : undefined;
    };
    const current =
      workspace.currentRevision === null ? undefined : readRevision(workspace.currentRevision);
    if (workspace.currentRevision !== null && current === undefined) return unavailable();
    const map = asMapView(current, workspace.selectedPath);
    if (query.kind === 'summary') return { map };
    const revisionMap =
      current?.commit === query.context.commit ? current : readRevision(query.context.commit);
    if (revisionMap === undefined) return { map, observation: { kind: 'unavailable' } };
    const observation = revisionMap.observations.find(
      (item) => item.id === query.target.id && item.scopeId === query.scopeId,
    );
    if (observation === undefined) return { map, observation: { kind: 'unavailable' } };
    if (observation.status === 'unconfirmed') {
      const { id, scopeId, title, description, status, uncertainty } = observation;
      return { map, observation: { id, scopeId, title, description, status, uncertainty } };
    }
    const evidence = observation.evidence;
    const source = RepositoryPath.decode(evidence?.path);
    if (
      evidence === undefined ||
      evidence.workspaceId !== workspaceId ||
      evidence.scopeId !== query.scopeId ||
      evidence.claimId !== observation.id ||
      evidence.revision !== query.context.commit ||
      source === undefined ||
      RepositoryPath.decode(workspace.selectedPath)?.contains(source.value) !== true ||
      evidence.url !==
        source.linkToGitHub({
          repositoryUrl: workspace.repositoryUrl,
          revision: query.context.commit,
          startLine: evidence.startLine,
          endLine: evidence.endLine,
        })
    )
      return { map, observation: { kind: 'unavailable' } };
    return { map, observation };
  }
}
