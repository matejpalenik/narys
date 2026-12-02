import { initialMapStatus } from '../../../domain/extraction-publication';
import { and, desc, eq, gt, isNotNull, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type {
  ReadAuthorizedWorkspaceView,
  WorkspaceReadPort,
} from '../../../application/workspace-ports';
import {
  MergeComparisonViewSchema,
  RepositoryAnalysisViewSchema,
  repositoryCoverageStatusSchema,
  type WorkspaceQuery,
  type WorkspaceReadResult,
} from '../../../view-contract';
import { AnalysisPhase, AnalysisScopeStatus } from '../../../domain/repository-analysis';
import { GitTreePath } from '../../../domain/git-tree-path';
import { RepositoryPath } from '../../../domain/identity';
import type { StartingMap } from '../../../domain/observations';
import {
  architecturePublication,
  architectureWorkspace,
  githubDelivery,
  mergeIntegration,
  mergeScan,
  workspaceGrant,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryMapPublication,
  repositoryInventoryEntry,
} from './schema-sqlite';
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
    observations: map.observations.map(({ id, scopeId, status, subjectId }) => ({
      id,
      scopeId,
      status,
      ...(subjectId === undefined ? {} : { subjectId }),
    })),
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
      if (workspace.trackedBranch !== null) {
        return this.readRepositoryAnalysis(transaction, workspace, workspace.trackedBranch, query);
      }
      if (query.kind === 'files' || query.kind === 'components') return undefined;
      return this.readProjection(transaction, workspace, query);
    });
  }

  private readRepositoryAnalysis(
    snapshot: Pick<NarysDatabase, 'select'>,
    workspace: typeof architectureWorkspace.$inferSelect,
    branch: string,
    query: WorkspaceQuery,
  ): WorkspaceReadResult | undefined {
    if (query.kind === 'files' && query.commit !== workspace.initialRevision) return undefined;
    const run = snapshot
      .select()
      .from(repositoryAnalysisRun)
      .where(
        and(
          eq(repositoryAnalysisRun.workspaceId, workspace.id),
          eq(repositoryAnalysisRun.commit, workspace.initialRevision),
        ),
      )
      .get();
    if (run === undefined) return undefined;
    const filesReady = run.phase === AnalysisPhase.Index && run.inventoryDigest !== null;
    const extraction = snapshot
      .select()
      .from(repositoryExtraction)
      .where(eq(repositoryExtraction.runId, run.id))
      .get();
    const publication = (id: string) =>
      snapshot
        .select()
        .from(repositoryMapPublication)
        .where(
          and(
            eq(repositoryMapPublication.id, id),
            eq(repositoryMapPublication.runId, run.id),
            eq(repositoryMapPublication.commit, run.commit),
          ),
        )
        .get();
    const current =
      extraction?.publicationId && workspace.currentRevision === run.commit
        ? publication(extraction.publicationId)
        : undefined;
    if (query.kind === 'components' || query.kind === 'observation') {
      const target =
        query.kind === 'components'
          ? query
          : query.context.kind === 'map'
            ? query.context
            : undefined;
      if (!target?.publicationId || target.commit !== run.commit) return undefined;
      const version = publication(target.publicationId);
      if (!version) return undefined;
      const decoded = WorkspacePersistenceMapperSqlite.decodeStartingMap(version.payload);
      if (
        decoded.workspaceId !== workspace.id ||
        decoded.repositoryId !== workspace.repositoryId ||
        decoded.commit !== run.commit ||
        !decoded.scopes.some((scope) => scope.id === query.scopeId)
      )
        return undefined;
      const relationships = decoded.relationships.filter((item) => item.scopeId === query.scopeId);
      const endpoints = new Set(
        relationships.flatMap((item) => [item.sourceElementId, item.targetElementId]),
      );
      if (query.kind === 'observation') {
        const shared = decoded.elements.find(
          (item) => endpoints.has(item.id) && item.evidenceClaimId === query.target.id,
        );
        return this.withObservation(decoded, workspace, query, false, shared?.scopeId);
      }
      return {
        map: asMapView(
          {
            ...decoded,
            elements: decoded.elements
              .filter((item) => item.scopeId === query.scopeId || endpoints.has(item.id))
              .map((item) => ({ ...item, scopeId: query.scopeId })),
            relationships,
            observations: decoded.observations.filter((item) => item.scopeId === query.scopeId),
          },
          workspace.selectedPath,
        ),
      };
    }
    if (query.kind !== 'summary' && query.kind !== 'files') return undefined;
    const coverageStatus = repositoryCoverageStatusSchema(AnalysisScopeStatus);
    const result: WorkspaceReadResult = {
      map: current
        ? { status: 'published', commit: run.commit, scopes: current.payload.scopes }
        : { status: 'unavailable' },
      repositoryAnalysis: {
        branch,
        commit: run.commit,
        sourceUrl: workspace.repositoryUrl,
        filesReady,
        status: RepositoryAnalysisViewSchema.shape.status.parse(run.status),
        ...(extraction
          ? {
              firstMap: {
                status:
                  extraction.completedAt === null
                    ? 'pending'
                    : initialMapStatus(
                        filesReady,
                        (extraction.scopes ?? []).map((item) => item.status),
                        current?.payload.observations.length ?? 0,
                      ),
                publicationId: current?.id ?? null,
                scopes: (extraction.scopes ?? []).map(({ id, label, phase, status, reason }) => ({
                  id,
                  label,
                  phase,
                  status,
                  reason,
                })),
              },
            }
          : {}),
        coverage: (run.coverage ?? []).map(({ project, status, reason }) => ({
          project,
          status: coverageStatus.parse(status),
          reason,
        })),
      },
    };
    if (query.kind !== 'files' || !filesReady) return result;
    const resolveLocation = (id: string) =>
      snapshot
        .select({ path: repositoryInventoryEntry.path, mode: repositoryInventoryEntry.mode })
        .from(repositoryInventoryEntry)
        .where(and(eq(repositoryInventoryEntry.runId, run.id), eq(repositoryInventoryEntry.id, id)))
        .get();
    const parent = query.parent === undefined ? undefined : resolveLocation(query.parent);
    const cursor = query.cursor === undefined ? undefined : resolveLocation(query.cursor);
    if (
      (query.parent !== undefined && parent?.mode !== '040000') ||
      (query.cursor !== undefined && cursor === undefined)
    )
      return undefined;
    const pageSize = 100;
    const entries = snapshot
      .select({
        id: repositoryInventoryEntry.id,
        path: repositoryInventoryEntry.path,
        mode: repositoryInventoryEntry.mode,
      })
      .from(repositoryInventoryEntry)
      .where(
        and(
          eq(repositoryInventoryEntry.runId, run.id),
          query.search
            ? and(
                ne(repositoryInventoryEntry.mode, '040000'),
                sql`instr(lower(${repositoryInventoryEntry.path}), lower(${GitTreePath.searchText(query.search)})) > 0`,
              )
            : eq(repositoryInventoryEntry.parent, parent?.path ?? ''),
          cursor === undefined ? undefined : gt(repositoryInventoryEntry.path, cursor.path),
        ),
      )
      .orderBy(repositoryInventoryEntry.path)
      .limit(pageSize + 1)
      .all();
    return {
      ...result,
      files: {
        entries: entries.slice(0, pageSize).map((entry) => ({
          ...entry,
          path: GitTreePath.display(entry.path),
          sourcePath: GitTreePath.forSourceUrl(entry.path),
        })),
        nextCursor: entries.length > pageSize ? (entries[pageSize - 1]?.id ?? null) : null,
      },
    };
  }

  private readProjection(
    snapshot: Pick<NarysDatabase, 'select'>,
    workspace: typeof architectureWorkspace.$inferSelect,
    query: Exclude<WorkspaceQuery, { kind: 'files' | 'components' }>,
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
    if (query.kind === 'summary') return { map, ...this.readMergeSummary(snapshot, workspaceId) };

    const context = query.context;
    if ('comparisonId' in context) {
      const row = snapshot
        .select()
        .from(mergeIntegration)
        .where(
          and(
            eq(mergeIntegration.workspaceId, workspaceId),
            eq(mergeIntegration.id, context.comparisonId),
          ),
        )
        .get();
      const comparison = MergeComparisonViewSchema.safeParse(row?.comparison);
      if (row === undefined || !comparison.success) return unavailable();
      const { side } = context;
      const commit = side === 'before' ? row.before : row.after;
      if (
        comparison.data.entry.id !== row.id ||
        comparison.data.entry.revisions.before !== row.before ||
        comparison.data.entry.revisions.after !== row.after ||
        (query.context.commit !== undefined && query.context.commit !== commit)
      )
        return unavailable();
      const payload = side === 'before' ? row.beforeMap : row.afterMap?.focused;
      if (payload == null) return unavailable();
      const revisionMap = WorkspacePersistenceMapperSqlite.decodeStartingMap(payload);
      if (
        revisionMap.workspaceId !== workspaceId ||
        revisionMap.repositoryId !== workspace.repositoryId ||
        revisionMap.path !== workspace.selectedPath ||
        revisionMap.commit !== commit ||
        !revisionMap.scopes.some(({ id }) => id === query.scopeId)
      )
        return unavailable();
      if (query.kind === 'canvas') {
        return { map: asMapView(revisionMap, workspace.selectedPath), comparison: comparison.data };
      }
      return this.withObservation(revisionMap, workspace, query, false);
    }

    if (query.kind === 'canvas') return unavailable();
    const revisionMap =
      current?.commit === query.context.commit ? current : readRevision(query.context.commit);
    if (revisionMap === undefined) return { map, observation: { kind: 'unavailable' } };
    return this.withObservation(
      revisionMap,
      workspace,
      query,
      revisionMap.commit === workspace.initialRevision,
    );
  }

  private readMergeSummary(
    snapshot: Pick<NarysDatabase, 'select'>,
    workspaceId: string,
  ): Pick<WorkspaceReadResult, 'progress' | 'recent'> {
    const scan = snapshot
      .select()
      .from(mergeScan)
      .where(eq(mergeScan.workspaceId, workspaceId))
      .get();
    const receipt = snapshot
      .select({ sequence: githubDelivery.sequence })
      .from(githubDelivery)
      .where(
        and(
          eq(githubDelivery.workspaceId, workspaceId),
          gt(githubDelivery.sequence, scan?.watermark ?? 0),
        ),
      )
      .get();
    const pending = snapshot
      .select({
        failure: mergeIntegration.failure,
        integration: mergeIntegration.integration,
        status: mergeIntegration.status,
      })
      .from(mergeIntegration)
      .where(
        and(
          eq(mergeIntegration.workspaceId, workspaceId),
          eq(mergeIntegration.superseded, false),
          ne(mergeIntegration.status, 'complete'),
        ),
      )
      .orderBy(mergeIntegration.nextAttemptAt)
      .limit(100)
      .all();
    const coarse = alias(mergeIntegration, 'coarse_listing');
    const activeCoarse = snapshot
      .select({ id: coarse.id })
      .from(coarse)
      .where(
        and(
          eq(coarse.workspaceId, workspaceId),
          eq(coarse.id, sql`json_extract(${mergeIntegration.integration}, '$.replaces')`),
          eq(coarse.superseded, false),
        ),
      );
    const eligible = snapshot
      .select({ comparison: mergeIntegration.comparison })
      .from(mergeIntegration)
      .where(
        and(
          eq(mergeIntegration.workspaceId, workspaceId),
          eq(mergeIntegration.superseded, false),
          isNotNull(mergeIntegration.comparison),
          notExists(activeCoarse),
        ),
      )
      .orderBy(
        desc(sql`json_extract(${mergeIntegration.integration}, '$.committedAt')`),
        desc(mergeIntegration.id),
      )
      .limit(20)
      .all();
    const gaps = pending.flatMap(({ failure, integration }) => {
      if (failure === null) return [];
      const label =
        integration.attribution.kind === 'pull-request'
          ? `PR #${integration.attribution.number}`
          : `${integration.revisions.before.slice(0, 8)} → ${integration.revisions.after.slice(0, 8)}`;
      return [{ label, reason: failure }];
    });
    if (scan?.failure != null) gaps.unshift({ label: 'Branch history', reason: scan.failure });
    return {
      progress: {
        checking:
          receipt !== undefined ||
          scan?.leaseToken != null ||
          pending.some(({ status }) => status === 'queued' || status === 'running'),
        gaps,
      },
      recent: eligible.flatMap(({ comparison }) => {
        const decoded = MergeComparisonViewSchema.safeParse(comparison);
        return decoded.success ? [decoded.data.entry] : [];
      }),
    };
  }

  private withObservation(
    revisionMap: StartingMap,
    workspace: typeof architectureWorkspace.$inferSelect,
    query: Extract<WorkspaceQuery, { readonly kind: 'observation' }>,
    requireAreaEvidence: boolean,
    linkedScopeId?: string,
  ): WorkspaceReadResult {
    const map = asMapView(revisionMap, workspace.selectedPath);
    const observation = revisionMap.observations.find(
      (item) => item.id === query.target.id && item.scopeId === (linkedScopeId ?? query.scopeId),
    );
    if (observation === undefined) return unavailable();
    const evidence = observation.evidence;
    if (observation.status === 'unconfirmed' && evidence === undefined) return { map, observation };
    if (!evidence) return unavailable();
    for (const span of observation.targetEvidence
      ? [evidence, observation.targetEvidence]
      : [evidence]) {
      const source = RepositoryPath.decode(span.path);
      if (
        span.workspaceId !== workspace.id ||
        span.scopeId !== observation.scopeId ||
        span.claimId !== observation.id ||
        span.revision !== query.context.commit ||
        source === undefined ||
        (requireAreaEvidence &&
          RepositoryPath.decode(workspace.selectedPath)?.contains(source.value) !== true) ||
        span.url !==
          source.linkToGitHub({
            repositoryUrl: workspace.repositoryUrl,
            revision: query.context.commit,
            startLine: span.startLine,
            endLine: span.endLine,
          })
      )
        return unavailable();
    }
    return { map, observation };
  }
}
