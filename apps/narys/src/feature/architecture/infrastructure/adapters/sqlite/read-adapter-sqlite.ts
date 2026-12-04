import { initialMapStatus } from '../../../domain/extraction-publication';
import { extractionPathCoverageGroups } from '../../../application/extraction-ports';
import { and, desc, eq, gt, isNotNull, ne, notExists, or, sql } from 'drizzle-orm';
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
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  projectIndexScopeId,
} from '../../../domain/repository-analysis';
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
  repositoryMappingProject,
  repositoryExtractionInvestigation,
  repositoryCoverageEntry,
  repositoryMapPublication,
  repositoryMapClaim,
  repositoryMapPage,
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
    projectionRoot: map.projectionRoot,
    elements: map.elements.map(
      ({ id, scopeId, name, kind, presentation, evidenceClaimId, expandableScopeId }) => ({
        id,
        scopeId,
        name,
        kind,
        presentation,
        evidenceClaimId,
        expandableScopeId,
      }),
    ),
    relationships: map.relationships.map(
      ({
        id,
        scopeId,
        sourceElementId,
        targetElementId,
        kind,
        evidenceClaimId,
        evidenceScopeId,
        sourceGroupElementId,
        targetGroupElementId,
        endpointPaths,
        presentation,
        predicateIri,
      }) => ({
        id,
        scopeId,
        sourceElementId,
        targetElementId,
        kind,
        evidenceClaimId,
        evidenceScopeId,
        sourceGroupElementId,
        targetGroupElementId,
        ...(endpointPaths && { endpointPaths }),
        ...(presentation && { presentation }),
        ...(predicateIri && { predicateIri }),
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
      if (
        query.kind === 'files' ||
        query.kind === 'components' ||
        query.kind === 'coverage-paths' ||
        query.kind === 'component-search'
      )
        return undefined;
      return this.readProjection(transaction, workspace, query);
    });
  }

  private readRepositoryAnalysis(
    snapshot: Pick<NarysDatabase, 'select' | 'all'>,
    workspace: typeof architectureWorkspace.$inferSelect,
    branch: string,
    query: WorkspaceQuery,
  ): WorkspaceReadResult | undefined {
    if (
      (query.kind === 'files' || query.kind === 'coverage-paths') &&
      query.commit !== workspace.initialRevision
    )
      return undefined;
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
    if (query.kind === 'coverage-paths') return this.readCoveragePaths(snapshot, run.id, query);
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
    if (query.kind === 'component-search') {
      if (
        !current ||
        current.id !== query.publicationId ||
        current.commit !== query.commit ||
        current.payload.workspaceId !== workspace.id ||
        current.payload.repositoryId !== workspace.repositoryId ||
        current.payload.commit !== query.commit ||
        !current.payload.projectionRoot
      )
        return undefined;
      return this.searchComponents(
        snapshot,
        run.id,
        current.graphDigest,
        current.payload.projectionRoot,
        query,
      );
    }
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
        decoded.commit !== run.commit
      )
        return undefined;
      if (decoded.projectionRoot !== undefined) {
        if (extraction?.publicationId !== version.id) return undefined;
        const graph = version.graphDigest;
        const scopeId = query.scopeId;
        if (query.kind === 'observation') {
          const claim = snapshot
            .select({ observation: repositoryMapClaim.observation })
            .from(repositoryMapClaim)
            .where(
              and(
                eq(repositoryMapClaim.runId, run.id),
                eq(repositoryMapClaim.graph, graph),
                eq(repositoryMapClaim.scopeId, scopeId),
                eq(repositoryMapClaim.claimId, query.target.id),
              ),
            )
            .get();
          return claim
            ? this.withObservation(
                { ...decoded, observations: [claim.observation] },
                workspace,
                query,
                false,
              )
            : undefined;
        }
        const page = snapshot
          .select()
          .from(repositoryMapPage)
          .where(
            and(
              eq(repositoryMapPage.runId, run.id),
              eq(repositoryMapPage.graph, graph),
              eq(repositoryMapPage.scopeId, scopeId),
              eq(repositoryMapPage.cursor, query.cursor ?? ''),
            ),
          )
          .get();
        return (
          page && {
            map: {
              ...asMapView(page.payload, workspace.selectedPath),
              nextCursor: page.nextCursor,
            },
          }
        );
      }
      if (!decoded.scopes.some((scope) => scope.id === query.scopeId)) return undefined;
      if (query.kind === 'observation')
        return this.withObservation(decoded, workspace, query, false);
      const relationships = decoded.relationships.filter((item) => item.scopeId === query.scopeId);
      const endpoints = new Set(
        relationships.flatMap((item) => [item.sourceElementId, item.targetElementId]),
      );
      return {
        map: asMapView(
          {
            ...decoded,
            elements: decoded.elements.filter(
              (item) => item.scopeId === query.scopeId || endpoints.has(item.id),
            ),
            relationships,
            observations: decoded.observations.filter((item) => item.scopeId === query.scopeId),
          },
          workspace.selectedPath,
        ),
      };
    }
    if (query.kind !== 'summary' && query.kind !== 'files') return undefined;
    const coverageStatus = repositoryCoverageStatusSchema(AnalysisScopeStatus);
    const storedScopes = extraction?.mappingDiscovery
      ? snapshot
          .select({ checkpoint: repositoryMappingProject.checkpoint })
          .from(repositoryMappingProject)
          .where(eq(repositoryMappingProject.runId, run.id))
          .orderBy(repositoryMappingProject.id)
          .all()
          .map(({ checkpoint }) => checkpoint)
      : (extraction?.scopes ?? []);
    const counts = new Map(
      snapshot
        .select({
          groupId: repositoryCoverageEntry.groupId,
          count: sql<number>`count(*)`,
        })
        .from(repositoryCoverageEntry)
        .where(eq(repositoryCoverageEntry.runId, run.id))
        .groupBy(repositoryCoverageEntry.groupId)
        .all()
        .map(({ groupId, count }) => [groupId, count]),
    );
    const usesInvestigations = storedScopes.some(
      ({ investigationProgress }) => investigationProgress,
    );
    const coveredIndexGaps = (run.coverage ?? []).filter(
      (item) =>
        counts.has(projectIndexScopeId(item)) ||
        (usesInvestigations && item.status !== AnalysisScopeStatus.Checked),
    );
    const investigationGaps = snapshot
      .select({
        id: repositoryExtractionInvestigation.id,
        outcome: repositoryExtractionInvestigation.outcome,
      })
      .from(repositoryExtractionInvestigation)
      .where(
        and(
          eq(repositoryExtractionInvestigation.runId, run.id),
          or(
            sql`${repositoryExtractionInvestigation.id} in (select ${repositoryCoverageEntry.groupId} from ${repositoryCoverageEntry} where ${repositoryCoverageEntry.runId} = ${run.id})`,
            sql`json_array_length(json_extract(${repositoryExtractionInvestigation.outcome}, '$.attempt.investigation.gaps')) > 0`,
            sql`json_array_length(json_extract(${repositoryExtractionInvestigation.outcome}, '$.pathCoverage')) > 0`,
            sql`json_extract(${repositoryExtractionInvestigation.outcome}, '$.reason') = 'scope-deadline'`,
          ),
        ),
      )
      .all();
    const coverageScopes = [
      ...storedScopes.filter(
        ({ id, label, reason, investigationProgress, status }) =>
          (!investigationProgress || counts.has(id) || status === AnalysisScopeStatus.Checked) &&
          !coveredIndexGaps.some((item) => item.project === label && item.reason === reason),
      ),
      ...coveredIndexGaps.map((item) => ({
        id: projectIndexScopeId(item),
        label: item.project,
        phase: AnalysisPhase.Index,
        status: item.status,
        reason: item.reason,
      })),
      ...investigationGaps.flatMap(({ id, outcome }) => [
        ...(counts.has(id) ? [{ ...outcome, id }] : []),
        ...(outcome.reason === 'scope-deadline' && !outcome.attempt && counts.has(`${id}:deadline`)
          ? [
              {
                id: `${id}:deadline`,
                label: outcome.label,
                phase: AnalysisPhase.Extraction,
                status: AnalysisScopeStatus.Unexamined,
                reason: 'scope-deadline',
              },
            ]
          : []),
        ...extractionPathCoverageGroups(id, outcome.pathCoverage ?? [])
          .filter((group) => counts.has(group.id))
          .map(({ id, phase, status, reason }) => ({
            id,
            phase,
            status,
            reason,
            label: outcome.label,
            reportedReason: true,
          })),
        ...[...new Set(outcome.attempt?.investigation?.gaps.map(({ reason }) => reason))]
          .filter((reason) => counts.has(`${id}:${reason}`))
          .map((reason) => ({
            id: `${id}:${reason}`,
            label: outcome.label,
            phase: AnalysisPhase.Extraction,
            status: AnalysisScopeStatus.Unexamined,
            reason,
          })),
      ]),
    ];
    const result: WorkspaceReadResult = {
      map: current
        ? {
            status: 'published',
            commit: run.commit,
            scopes: current.payload.scopes,
            projectionRoot: current.payload.projectionRoot,
          }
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
                        [...storedScopes, ...(extraction.mappingDiscovery ? coverageScopes : [])]
                          .filter(({ reason }) => reason !== 'excluded-by-narysignore')
                          .map(({ status }) => status),
                        current?.payload.findingCount ?? current?.payload.observations.length ?? 0,
                      ),
                publicationId: current?.id ?? null,
                scopes: [...new Map(coverageScopes.map((scope) => [scope.id, scope])).values()].map(
                  (scope) => ({
                    id: scope.id,
                    label: scope.label,
                    phase: scope.phase,
                    status: scope.status,
                    reason: scope.reason,
                    ...('reportedReason' in scope &&
                      scope.reportedReason === true && { reportedReason: true }),
                    ...(counts.has(scope.id) && { pathCount: counts.get(scope.id) }),
                  }),
                ),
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

  private searchComponents(
    snapshot: Pick<NarysDatabase, 'all'>,
    runId: string,
    graph: string,
    root: string,
    query: Extract<WorkspaceQuery, { kind: 'component-search' }>,
  ): WorkspaceReadResult {
    type Location = { scopeId: string; cursor: string };
    type Match = Location & { elementId: string; label: string };
    const matches = snapshot.all<Match>(sql`
      select page.scope_id as scopeId, page.cursor,
        json_extract(entry.value, '$.id') as elementId,
        json_extract(entry.value, '$.name') as label
      from repository_map_page page, json_each(page.payload, '$.elements') entry
      where page.run_id = ${runId} and page.graph_digest = ${graph}
        and json_extract(entry.value, '$.scopeId') = page.scope_id
        and json_extract(entry.value, '$.id') > ${query.cursor ?? ''}
        and instr(lower(json_extract(entry.value, '$.name')), lower(${query.search})) > 0
      order by elementId
      limit 41
    `);
    const parents = new Map<string, Location | undefined>();
    const pageLocation = ({ scopeId, cursor }: Location) => ({
      scopeId,
      ...(cursor && { cursor }),
    });
    const items = matches.slice(0, 40).flatMap(({ elementId, label, scopeId, cursor }) => {
      const visited = new Set([scopeId]);
      const path = [pageLocation({ scopeId, cursor })];
      let child = scopeId;
      while (child !== root) {
        if (!parents.has(child)) {
          const owners = snapshot.all<Location>(sql`
            select page.scope_id as scopeId, page.cursor
            from repository_map_page page, json_each(page.payload, '$.elements') entry
            where page.run_id = ${runId} and page.graph_digest = ${graph}
              and json_extract(entry.value, '$.expandableScopeId') = ${child}
              and json_extract(entry.value, '$.scopeId') = page.scope_id
            limit 2
          `);
          parents.set(child, owners.length === 1 ? owners[0] : undefined);
        }
        const owner = parents.get(child);
        if (!owner || visited.has(owner.scopeId)) return [];
        child = owner.scopeId;
        visited.add(child);
        path.push(pageLocation(owner));
      }
      return [{ elementId, label, path: path.reverse() }];
    });
    const nextCursor = matches.length > 40 ? matches[39]?.elementId : undefined;
    return {
      map: { status: 'published', commit: query.commit, projectionRoot: root },
      componentSearch: {
        publicationId: query.publicationId,
        commit: query.commit,
        items,
        ...(nextCursor && { nextCursor }),
      },
    };
  }

  private readCoveragePaths(
    snapshot: Pick<NarysDatabase, 'select'>,
    runId: string,
    query: Extract<WorkspaceQuery, { kind: 'coverage-paths' }>,
  ): WorkspaceReadResult | undefined {
    const members = and(
      eq(repositoryCoverageEntry.runId, runId),
      eq(repositoryCoverageEntry.groupId, query.groupId),
    );
    const joined = and(
      eq(repositoryInventoryEntry.runId, repositoryCoverageEntry.runId),
      eq(repositoryInventoryEntry.path, repositoryCoverageEntry.path),
    );
    const read = () =>
      snapshot
        .select({
          id: repositoryInventoryEntry.id,
          path: repositoryInventoryEntry.path,
          mode: repositoryInventoryEntry.mode,
        })
        .from(repositoryCoverageEntry)
        .innerJoin(repositoryInventoryEntry, joined);
    const after = query.cursor
      ? read()
          .where(and(members, eq(repositoryInventoryEntry.id, query.cursor)))
          .get()
      : undefined;
    if (query.cursor && !after) return undefined;
    const rows = read()
      .where(and(members, after && gt(repositoryInventoryEntry.path, after.path)))
      .orderBy(repositoryInventoryEntry.path)
      .limit(101)
      .all();
    if (rows.length === 0 && !after) return undefined;
    return {
      map: { status: 'unavailable' },
      coveragePaths: {
        commit: query.commit,
        groupId: query.groupId,
        entries: rows.slice(0, 100).map(({ id, path, mode }) => ({
          id,
          path: GitTreePath.display(path),
          sourcePath: GitTreePath.forSourceUrl(path),
          mode,
        })),
        nextCursor: rows.length > 100 ? (rows[99]?.id ?? null) : null,
      },
    };
  }

  private readProjection(
    snapshot: Pick<NarysDatabase, 'select'>,
    workspace: typeof architectureWorkspace.$inferSelect,
    query: Exclude<
      WorkspaceQuery,
      { kind: 'files' | 'components' | 'coverage-paths' | 'component-search' }
    >,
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
  ): WorkspaceReadResult {
    const map = asMapView(revisionMap, workspace.selectedPath);
    const observation = revisionMap.observations.find(
      (item) => item.id === query.target.id && item.scopeId === query.scopeId,
    );
    if (observation === undefined) return unavailable();
    const evidence = observation.evidence;
    if (observation.status === 'unconfirmed' && evidence === undefined) return { map, observation };
    if (!evidence) return unavailable();
    for (const span of [
      evidence,
      observation.targetEvidence,
      ...(observation.additionalEvidence ?? []),
    ]) {
      if (!span) continue;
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
