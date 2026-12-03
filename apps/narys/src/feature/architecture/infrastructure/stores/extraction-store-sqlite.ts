import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type {
  ExtractionLease,
  ExtractionScope,
  ExtractionStore,
  SaveDispatchCheckpoint,
  ManagedDispatchCheckpoint,
  TaskAttempt,
  PrepareExtractionPublication,
  SaveInvestigationCheckpoint,
} from '../../application/extraction-ports';
import type { ArtifactDigest } from '../../application/repository-analysis';
import { extractionPathCoverageGroups } from '../../application/extraction-ports';
import { AnalysisPhase, AnalysisScopeStatus } from '../../domain/repository-analysis';
import { initialMapStatus } from '../../domain/extraction-publication';
import { GitTreePath } from '../../domain/git-tree-path';
import type { StartingMap } from '../../domain/observations';
import type { NarysDatabase, NarysTransaction } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryMappingAttempt,
  repositoryMappingProviderBlock,
  repositoryCoverageEntry,
  repositoryMapPublication,
  repositoryMapClaim,
  repositoryMapPage,
  repositoryMapStage,
} from '../adapters/sqlite/schema-sqlite';
import { SqliteRepositoryAnalysisStore } from './repository-analysis-store-sqlite';

class StaleExtraction extends Error {}

type ProjectionRow =
  | { readonly page: typeof repositoryMapPage.$inferInsert }
  | { readonly claim: typeof repositoryMapClaim.$inferInsert };

/** Checkpoints one attempt at a time and guards initial map publication. */
export class SqliteExtractionStore implements ExtractionStore {
  constructor(
    private readonly db: NarysDatabase,
    private readonly providerDestination = 'managed-codex',
  ) {}

  /** Reads the usage gate for this provider configuration without releasing a run lease. */
  providerRetryAt(): number | undefined {
    return this.db
      .select({ retryAt: repositoryMappingProviderBlock.retryAt })
      .from(repositoryMappingProviderBlock)
      .where(eq(repositoryMappingProviderBlock.destination, this.providerDestination))
      .get()?.retryAt;
  }

  /** Extends provider backoff only on an observation made by the active worker. */
  blockProvider(lease: ExtractionLease, retryAt: number): void {
    this.db.transaction(
      (tx) => {
        if (
          !tx
            .select({ run: repositoryExtraction.runId })
            .from(repositoryExtraction)
            .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
            .where(this.active(lease))
            .get()
        )
          return;
        tx.insert(repositoryMappingProviderBlock)
          .values({ destination: this.providerDestination, retryAt })
          .onConflictDoUpdate({
            target: repositoryMappingProviderBlock.destination,
            set: { retryAt: sql`max(${repositoryMappingProviderBlock.retryAt}, ${retryAt})` },
          })
          .run();
      },
      { behavior: 'immediate' },
    );
  }

  /** Claims a due sealed index under a short write transaction. */
  lease(now: number, registry: ArtifactDigest, workspaceId?: string): ExtractionLease | undefined {
    return this.db.transaction(
      (tx) => {
        const row = tx
          .select({
            workspace: architectureWorkspace,
            run: repositoryAnalysisRun,
            extraction: repositoryExtraction,
          })
          .from(repositoryAnalysisRun)
          .innerJoin(
            architectureWorkspace,
            and(
              eq(repositoryAnalysisRun.workspaceId, architectureWorkspace.id),
              eq(repositoryAnalysisRun.commit, architectureWorkspace.initialRevision),
            ),
          )
          .leftJoin(repositoryExtraction, eq(repositoryAnalysisRun.id, repositoryExtraction.runId))
          .where(
            and(
              workspaceId === undefined ? undefined : eq(architectureWorkspace.id, workspaceId),
              eq(repositoryAnalysisRun.phase, AnalysisPhase.Index),
              eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Checked),
              isNull(architectureWorkspace.currentRevision),
              isNull(repositoryExtraction.completedAt),
              or(
                isNull(repositoryExtraction.runId),
                and(
                  eq(repositoryExtraction.registryDigest, registry),
                  lte(repositoryExtraction.nextAttemptAt, now),
                  or(
                    isNull(repositoryExtraction.leaseExpiresAt),
                    lte(repositoryExtraction.leaseExpiresAt, now),
                  ),
                ),
              ),
            ),
          )
          .orderBy(repositoryAnalysisRun.nextAttemptAt, repositoryAnalysisRun.id)
          .get();
        if (!row || row.workspace.trackedBranch === null) return undefined;
        const { workspace, run, extraction } = row;
        const indexed = new SqliteRepositoryAnalysisStore(tx).indexedRevision(
          {
            runId: run.id,
            workspaceId: workspace.id,
            source: {
              branch: row.workspace.trackedBranch,
              commit: run.commit,
              sourceCodeRepository: {
                id: workspace.repositoryId,
                owner: workspace.repositoryOwner,
                name: workspace.repositoryName,
                url: workspace.repositoryUrl,
              },
            },
          },
          registry,
        );
        if (indexed === undefined) return undefined;
        const fence = randomUUID();
        const leaseExpiresAt = Date.now() + 120_000;
        if (extraction)
          tx.update(repositoryExtraction)
            .set({ leaseToken: fence, leaseExpiresAt })
            .where(eq(repositoryExtraction.runId, run.id))
            .run();
        else
          tx.insert(repositoryExtraction)
            .values({
              runId: run.id,
              registryDigest: registry,
              nextAttemptAt: now,
              leaseToken: fence,
              leaseExpiresAt,
            })
            .run();
        return {
          indexed,
          fence,
          workspaceVersion: workspace.version,
          scopes: extraction?.scopes ?? null,
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Releases a lease only after retaining the exact scope checkpoint. */
  save(...[lease, scopes, due]: Parameters<ExtractionStore['save']>): boolean {
    if (lease.scopes === null && scopes?.some(({ pendingPaths }) => pendingPaths !== undefined)) {
      return this.db.transaction(
        (tx) => {
          const checkpoint = scopes.map((scope) => {
            const checkpointScope = { ...scope };
            delete checkpointScope.pendingPaths;
            return checkpointScope;
          });
          const saved = tx
            .update(repositoryExtraction)
            .set({
              scopes: checkpoint,
              nextAttemptAt: due,
              leaseToken: null,
              leaseExpiresAt: null,
            })
            .where(this.active(lease))
            .run();
          if (saved.changes !== 1) return false;
          const runId = lease.indexed.run.runId;
          for (const { id, pendingPaths = [] } of scopes) {
            for (let offset = 0; offset < pendingPaths.length; offset += 250) {
              tx.insert(repositoryCoverageEntry)
                .values(
                  pendingPaths.slice(offset, offset + 250).map((path) => ({
                    runId,
                    groupId: id,
                    path: GitTreePath.fromText(path),
                  })),
                )
                .run();
            }
          }
          return true;
        },
        { behavior: 'immediate' },
      );
    }
    return (
      this.db
        .update(repositoryExtraction)
        .set({ scopes, nextAttemptAt: due, leaseToken: null, leaseExpiresAt: null })
        .where(this.active(lease))
        .run().changes === 1
    );
  }

  /** Persists the active read under the same plan, lease, and unpublished workspace. */
  savePreparation({
    lease,
    project,
    checkpoint,
  }: Parameters<NonNullable<ExtractionStore['savePreparation']>>[0]): boolean {
    return this.db.transaction(
      (tx) => {
        const current = tx
          .select({ scopes: repositoryExtraction.scopes })
          .from(repositoryExtraction)
          .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
          .where(this.active(lease))
          .get();
        const active = current?.scopes?.find(({ id }) => id === project.id);
        const progress = active?.investigationProgress;
        if (
          !current?.scopes ||
          !progress ||
          active?.attempt ||
          progress.plan !== checkpoint.plan ||
          progress.ordinal !== checkpoint.ordinal ||
          progress.sourceOffset !== checkpoint.sourceOffset ||
          (checkpoint.followUpKey !== undefined &&
            progress.followUps?.[0]?.key !== checkpoint.followUpKey)
        )
          return false;
        const scopes = current.scopes.map((item) =>
          item.id === project.id
            ? {
                ...item,
                investigationProgress: { ...progress, preparation: checkpoint },
              }
            : item,
        );
        return (
          tx.update(repositoryExtraction).set({ scopes }).where(this.active(lease)).run()
            .changes === 1
        );
      },
      { behavior: 'immediate' },
    );
  }

  /** Loads an existing journal only for the exact prepared task. */
  dispatchCheckpoint(
    lease: ExtractionLease,
    attempt: TaskAttempt,
  ): ManagedDispatchCheckpoint | undefined {
    return this.db
      .select({ checkpoint: repositoryMappingAttempt.checkpoint })
      .from(repositoryMappingAttempt)
      .where(
        and(
          eq(repositoryMappingAttempt.runId, lease.indexed.run.runId),
          eq(repositoryMappingAttempt.id, attempt.attemptId),
          eq(repositoryMappingAttempt.request, attempt.request),
        ),
      )
      .get()?.checkpoint;
  }

  /** Commits the exact intent or receipt under the current scope, workspace and lease. */
  saveDispatchCheckpoint({ lease, attempt, checkpoint }: SaveDispatchCheckpoint): boolean {
    return this.db.transaction(
      (tx) => {
        const current = tx
          .select({ scopes: repositoryExtraction.scopes })
          .from(repositoryExtraction)
          .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
          .where(this.active(lease))
          .get();
        if (
          !current?.scopes?.some(
            ({ attempt: saved }) =>
              saved?.attemptId === attempt.attemptId &&
              saved.request === attempt.request &&
              saved.scopeId === attempt.scopeId,
          )
        )
          return false;
        return (
          tx
            .insert(repositoryMappingAttempt)
            .values({
              id: attempt.attemptId,
              runId: lease.indexed.run.runId,
              request: attempt.request,
              checkpoint,
            })
            .onConflictDoUpdate({
              target: repositoryMappingAttempt.id,
              set: { checkpoint },
              setWhere: sql`${repositoryMappingAttempt.runId} = ${lease.indexed.run.runId} and ${repositoryMappingAttempt.request} = ${attempt.request}`,
            })
            .run().changes === 1
        );
      },
      { behavior: 'immediate' },
    );
  }

  /** Commits the terminal receipt and advances the project cursor as one fenced SQLite write. */
  saveInvestigation({
    lease,
    scopes,
    project,
    outcome,
    nextDueAt,
  }: SaveInvestigationCheckpoint): boolean {
    const attempt = outcome.attempt;
    const assignment = attempt?.investigation;
    const expected = project.investigationProgress;
    const { run } = lease.indexed;
    if (!expected) return false;
    const expired = outcome.expiredPreparation;
    const expiredBeforePreparation =
      !attempt &&
      expired !== undefined &&
      outcome.status === AnalysisScopeStatus.Failed &&
      outcome.reason === 'scope-deadline' &&
      expired.plan === expected.plan &&
      expired.ordinal === expected.ordinal &&
      expired.sourceOffset === expected.sourceOffset &&
      (expired.followUpKey === undefined || expired.followUpKey === expected.followUps?.[0]?.key);
    if (
      !expiredBeforePreparation &&
      (!attempt ||
        !assignment ||
        assignment.projectScopeId !== project.id ||
        assignment.ordinal !== expected.ordinal ||
        assignment.sourceOffset !== expected.sourceOffset ||
        (assignment.followUp !== undefined &&
          assignment.followUp.key !== expected.followUps?.[0]?.key) ||
        attempt.run.runId !== run.runId ||
        attempt.run.source.commit !== run.source.commit)
    )
      return false;
    const gaps = assignment?.gaps ?? [];
    const analyzedPaths = assignment?.seeds
      ? [...new Set(assignment.seeds.map(({ path }) => path))]
      : assignment?.followUp
        ? gaps.length > 0
          ? []
          : [assignment.followUp.seed]
        : (assignment?.ownedPaths ?? []);
    const { pathCoverage } = outcome;
    if (pathCoverage?.some(({ path }) => !analyzedPaths.includes(path))) return false;
    const pending = new Set(
      outcome.continuedInvestigations?.flatMap(({ seed, kind }) =>
        kind === 'binding' ? [] : [seed],
      ),
    );
    if ([...pending].some((path) => !analyzedPaths.includes(path))) return false;
    if (assignment?.nextSourceByteOffset !== undefined && !assignment.followUp)
      for (const { path, endByte } of assignment.ranges ?? [])
        if (endByte === assignment.nextSourceByteOffset) pending.add(path);
    for (const work of scopes.find(({ id }) => id === project.id)?.investigationProgress
      ?.followUps ?? [])
      if (work.kind === 'continuation') pending.add(work.seed);
    const id =
      attempt?.scopeId ??
      `expired-${createHash('sha256')
        .update(JSON.stringify([run.runId, project.id, expected.ordinal]))
        .digest('hex')
        .slice(0, 24)}`;
    return this.db.transaction(
      (tx) => {
        const active = tx
          .select({ scopes: repositoryExtraction.scopes })
          .from(repositoryExtraction)
          .where(this.active(lease))
          .get();
        const cursor = active?.scopes?.find(({ id }) => id === project.id)?.investigationProgress;
        const workspace = tx
          .select({
            version: architectureWorkspace.version,
            revision: architectureWorkspace.currentRevision,
          })
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, run.workspaceId))
          .get();
        if (
          cursor?.ordinal !== expected.ordinal ||
          cursor.sourceOffset !== expected.sourceOffset ||
          cursor.sourceByteOffset !== expected.sourceByteOffset ||
          cursor.plan !== expected.plan ||
          (expired &&
            cursor.preparation &&
            JSON.stringify(cursor.preparation) !== JSON.stringify(expired)) ||
          cursor.followUps?.[0]?.key !== expected.followUps?.[0]?.key ||
          workspace?.version !== lease.workspaceVersion ||
          workspace.revision !== null
        )
          return false;
        tx.insert(repositoryExtractionInvestigation)
          .values({
            id,
            runId: run.runId,
            projectScopeId: project.id,
            ordinal: expected.ordinal,
            outcome,
          })
          .run();
        if (expired) {
          tx.insert(repositoryCoverageEntry)
            .values(
              [...new Set([expired.read.seed, expired.read.path])].map((path) => ({
                runId: run.runId,
                groupId: `${id}:deadline`,
                path: GitTreePath.fromText(path),
              })),
            )
            .onConflictDoNothing()
            .run();
        }
        const affected = new Set(gaps.map(({ path }) => path));
        if (expired?.read.kind === 'primary') affected.add(expired.read.path);
        const continued =
          assignment?.followUp ?? (expired?.followUpKey ? expected.followUps?.[0] : undefined);
        if (continued?.kind === 'continuation') affected.add(continued.seed);
        const disposedPaths = [...new Set([...(assignment?.ownedPaths ?? []), ...affected])].filter(
          (path) => !pending.has(path),
        );
        if (disposedPaths.length > 0)
          tx.delete(repositoryCoverageEntry)
            .where(
              and(
                eq(repositoryCoverageEntry.runId, run.runId),
                eq(repositoryCoverageEntry.groupId, project.id),
                inArray(
                  repositoryCoverageEntry.path,
                  disposedPaths.map((path) => GitTreePath.fromText(path)),
                ),
              ),
            )
            .run();
        for (const [reason, entries] of Map.groupBy(gaps, ({ reason }) => reason)) {
          tx.insert(repositoryCoverageEntry)
            .values(
              entries.map(({ path }) => ({
                runId: run.runId,
                groupId: `${id}:${reason}`,
                path: GitTreePath.fromText(path),
              })),
            )
            .run();
        }
        for (const group of extractionPathCoverageGroups(
          id,
          (pathCoverage ?? []).filter(({ path, binding }) => binding || !pending.has(path)),
        ))
          tx.insert(repositoryCoverageEntry)
            .values(
              group.paths.map((path) => ({
                runId: run.runId,
                groupId: group.id,
                path: GitTreePath.fromText(path),
              })),
            )
            .onConflictDoNothing()
            .run();
        const terminalPaths = analyzedPaths.filter((path) => !pending.has(path));
        if (
          !pathCoverage?.length &&
          terminalPaths.length > 0 &&
          outcome.status !== AnalysisScopeStatus.Checked
        )
          tx.insert(repositoryCoverageEntry)
            .values(
              terminalPaths.map((path) => ({
                runId: run.runId,
                groupId: id,
                path: GitTreePath.fromText(path),
              })),
            )
            .run();
        for (const { key, path, projectScopeId } of outcome.resolvedBindings ?? []) {
          if (projectScopeId === project.id)
            tx.delete(repositoryCoverageEntry)
              .where(
                and(
                  eq(repositoryCoverageEntry.runId, run.runId),
                  eq(repositoryCoverageEntry.groupId, `binding-${key}`),
                  eq(repositoryCoverageEntry.path, GitTreePath.fromText(path)),
                ),
              )
              .run();
        }
        tx.update(repositoryExtraction)
          .set({
            scopes: scopes.map((scope) =>
              scope.id === project.id ? this.withActiveCoverage(tx, run.runId, scope) : scope,
            ),
            nextAttemptAt: nextDueAt,
            leaseToken: null,
            leaseExpiresAt: null,
          })
          .where(eq(repositoryExtraction.runId, run.runId))
          .run();
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  private withActiveCoverage(
    tx: NarysTransaction,
    runId: string,
    scope: ExtractionScope,
  ): ExtractionScope {
    const progress = scope.investigationProgress;
    if (
      !progress?.plan ||
      scope.status === AnalysisScopeStatus.Queued ||
      scope.status === AnalysisScopeStatus.Running
    )
      return scope;
    const receipts = tx
      .select({
        id: repositoryExtractionInvestigation.id,
        outcome: repositoryExtractionInvestigation.outcome,
      })
      .from(repositoryExtractionInvestigation)
      .where(
        and(
          eq(repositoryExtractionInvestigation.runId, runId),
          eq(repositoryExtractionInvestigation.projectScopeId, scope.id),
        ),
      )
      .orderBy(repositoryExtractionInvestigation.ordinal)
      .all();
    const group = (id: string) =>
      tx
        .select({ groupId: repositoryCoverageEntry.groupId })
        .from(repositoryCoverageEntry)
        .where(
          and(eq(repositoryCoverageEntry.runId, runId), eq(repositoryCoverageEntry.groupId, id)),
        )
        .get();
    let active = progress.initialGap ?? null;
    for (const { id, outcome } of receipts) {
      if (active) break;
      active =
        extractionPathCoverageGroups(id, outcome.pathCoverage ?? []).find((entry) =>
          group(entry.id),
        )?.reason ??
        outcome.attempt?.investigation?.gaps.find(({ reason }) => group(`${id}:${reason}`))
          ?.reason ??
        (group(`${id}:deadline`) || group(id) ? outcome.reason : null);
    }
    return {
      ...scope,
      investigationProgress: { ...progress, firstGap: active },
      status: active
        ? scope.status === AnalysisScopeStatus.Checked
          ? AnalysisScopeStatus.Unresolved
          : scope.status
        : AnalysisScopeStatus.Checked,
      reason: active,
    };
  }

  /** Applies a bounded set of checked binding closures before a graph may be staged. */
  reconcileComposedCoverage({
    lease,
    resolvedBindings,
  }: Parameters<NonNullable<ExtractionStore['reconcileComposedCoverage']>>[0]) {
    const runId = lease.indexed.run.runId;
    return this.db.transaction(
      (tx): 'unchanged' | 'saved' | 'stale' => {
        const state = tx
          .select({ scopes: repositoryExtraction.scopes })
          .from(repositoryExtraction)
          .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
          .where(this.active(lease))
          .get();
        if (
          !state?.scopes ||
          state.scopes.some(
            ({ status }) =>
              status === AnalysisScopeStatus.Queued || status === AnalysisScopeStatus.Running,
          )
        )
          return 'stale';
        const known = new Set(state.scopes.map(({ id }) => id));
        const affected = new Set<string>();
        let written = 0;
        for (const { key, path, projectScopeId } of resolvedBindings) {
          if (!known.has(projectScopeId)) continue;
          const changes = tx
            .delete(repositoryCoverageEntry)
            .where(
              and(
                eq(repositoryCoverageEntry.runId, runId),
                eq(repositoryCoverageEntry.groupId, `binding-${key}`),
                eq(repositoryCoverageEntry.path, GitTreePath.fromText(path)),
              ),
            )
            .run().changes;
          if (changes) {
            affected.add(projectScopeId);
            written += changes;
          }
          if (written === 64) break;
        }
        if (affected.size === 0) return 'unchanged';
        const scopes = state.scopes.map((scope) =>
          affected.has(scope.id) ? this.withActiveCoverage(tx, runId, scope) : scope,
        );
        tx.update(repositoryExtraction)
          .set({ scopes, leaseToken: null, leaseExpiresAt: null })
          .where(this.active(lease))
          .run();
        return 'saved';
      },
      { behavior: 'immediate' },
    );
  }

  /** Reads the immutable child dispositions for the current run in stable project order. */
  *investigationOutcomes(lease: ExtractionLease): Iterable<ExtractionScope> {
    const { runId, projectScopeId, ordinal, outcome } = repositoryExtractionInvestigation;
    let after: { readonly project: string; readonly ordinal: number } | undefined;
    for (;;) {
      const page = this.db
        .select({ project: projectScopeId, ordinal, outcome })
        .from(repositoryExtractionInvestigation)
        .where(
          and(
            eq(runId, lease.indexed.run.runId),
            after &&
              or(
                gt(projectScopeId, after.project),
                and(eq(projectScopeId, after.project), gt(ordinal, after.ordinal)),
              ),
          ),
        )
        .orderBy(projectScopeId, ordinal)
        .limit(64)
        .all();
      const last = page.at(-1);
      if (!last) return;
      for (const entry of page) yield entry.outcome;
      after = { project: last.project, ordinal: last.ordinal };
    }
  }

  /** Loads a private generation only while the same workspace and coverage remain active. */
  pendingProjection(
    lease: ExtractionLease,
  ): Pick<PrepareExtractionPublication, 'graph' | 'coverage'> | undefined {
    const previous = this.db
      .select()
      .from(repositoryMapStage)
      .innerJoin(repositoryExtraction, eq(repositoryExtraction.runId, repositoryMapStage.runId))
      .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
      .where(this.active(lease))
      .get()?.repository_map_stage;
    if (
      !previous ||
      !this.matchesStage(previous, lease, previous.graph, previous.coverage) ||
      !this.hasArtifactDigest(lease.scopes, previous.coverage)
    )
      return undefined;
    return { graph: previous.graph, coverage: previous.coverage };
  }

  /** Writes one bounded batch under the active lease, then seals it before publication. */
  stageProjection({
    lease,
    map,
    graph,
    coverage,
  }: PrepareExtractionPublication): 'pending' | 'ready' | 'stale' {
    const { run, registry } = lease.indexed;
    if (
      !map.projectionRoot ||
      map.workspaceId !== run.workspaceId ||
      map.repositoryId !== run.source.sourceCodeRepository.id ||
      map.commit !== run.source.commit ||
      !lease.scopes ||
      initialMapStatus(
        true,
        lease.scopes.map(({ status }) => status),
        1,
      ) === 'pending' ||
      !this.hasArtifactDigest(map, graph) ||
      !this.hasArtifactDigest(lease.scopes, coverage)
    )
      return 'stale';
    const descriptor: StartingMap = {
      ...map,
      scopes: map.scopes.filter(({ id }) => id === map.projectionRoot),
      elements: [],
      relationships: [],
      observations: [],
      findingCount: map.observations.filter(({ status }) => status === 'supported').length,
    };
    if (descriptor.scopes.length !== 1 || descriptor.findingCount === 0) return 'stale';

    return this.db.transaction(
      (tx) => {
        const current = tx
          .select({ scopes: repositoryExtraction.scopes })
          .from(repositoryExtraction)
          .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
          .where(this.active(lease))
          .get();
        if (!current || !this.hasArtifactDigest(current.scopes, coverage)) return 'stale';
        const previous = tx
          .select()
          .from(repositoryMapStage)
          .where(eq(repositoryMapStage.runId, run.runId))
          .get();
        if (previous && !this.matchesStage(previous, lease, graph, coverage)) return 'stale';
        if (previous?.sealed) return 'ready';
        if (!previous) WorkspacePersistenceMapperSqlite.decodeStartingMap(map);

        const offset = previous?.offset ?? 0;
        const rows = this.projectionRows(run.runId, graph, map, descriptor, offset)
          .take(65)
          .toArray();
        const sealed = rows.length <= 64;
        const batch = rows.slice(0, 64);
        for (const row of batch) {
          if ('page' in row) tx.insert(repositoryMapPage).values(row.page).run();
          else tx.insert(repositoryMapClaim).values(row.claim).run();
        }
        const progress = { offset: offset + batch.length, sealed };
        tx.insert(repositoryMapStage)
          .values({
            runId: run.runId,
            graph,
            coverage,
            registry,
            workspaceVersion: lease.workspaceVersion,
            descriptor,
            ...progress,
          })
          .onConflictDoUpdate({ target: repositoryMapStage.runId, set: progress })
          .run();
        return 'pending';
      },
      { behavior: 'immediate' },
    );
  }

  /** Publishes one guarded generation or a terminal unavailable outcome as one write. */
  publish(
    ...[lease, scopes, map, graph, coverage]: Parameters<ExtractionStore['publish']>
  ): boolean {
    const { run } = lease.indexed;
    const now = Date.now();
    const status = initialMapStatus(
      true,
      scopes.map((scope) => scope.status),
      (map?.observations ?? []).filter((observation) => observation.status === 'supported').length,
    );
    if (status === 'pending' || (map === null) !== (status === 'unavailable')) return false;
    if (
      map !== null &&
      (map.commit !== run.source.commit ||
        map.workspaceId !== run.workspaceId ||
        map.repositoryId !== run.source.sourceCodeRepository.id)
    )
      return false;
    try {
      return this.db.transaction(
        (tx) => {
          const binding = this.workspaceBinding(lease);
          const workspace = tx
            .select({ id: architectureWorkspace.id })
            .from(architectureWorkspace)
            .where(binding)
            .get();
          if (!workspace) throw new StaleExtraction();
          let publicationId: string | null = null;
          if (map !== null) {
            publicationId = randomUUID();
            let payload = map;
            if (map.projectionRoot) {
              const stage = tx
                .select()
                .from(repositoryMapStage)
                .where(eq(repositoryMapStage.runId, run.runId))
                .get();
              const current = tx
                .select({ scopes: repositoryExtraction.scopes })
                .from(repositoryExtraction)
                .where(this.active(lease))
                .get();
              if (
                !stage?.sealed ||
                !this.matchesStage(stage, lease, graph, coverage) ||
                !current ||
                !this.hasArtifactDigest(current.scopes, coverage) ||
                !this.hasArtifactDigest(scopes, coverage) ||
                !this.hasArtifactDigest(map, graph)
              )
                throw new StaleExtraction();
              payload = stage.descriptor;
            } else WorkspacePersistenceMapperSqlite.decodeStartingMap(map);
            tx.insert(repositoryMapPublication)
              .values({
                id: publicationId,
                runId: run.runId,
                commit: run.source.commit,
                graphDigest: graph,
                coverageDigest: coverage,
                payload,
                createdAt: now,
              })
              .run();
            if (
              tx
                .update(architectureWorkspace)
                .set({
                  currentRevision: run.source.commit,
                  version: sql`${architectureWorkspace.version}+1`,
                })
                .where(binding)
                .run().changes !== 1
            )
              throw new StaleExtraction();
          }
          if (
            tx
              .update(repositoryExtraction)
              .set({
                publicationId,
                scopes,
                completedAt: now,
                leaseToken: null,
                leaseExpiresAt: null,
              })
              .where(this.active(lease))
              .run().changes !== 1
          )
            throw new StaleExtraction();
          return true;
        },
        { behavior: 'immediate' },
      );
    } catch (error) {
      if (error instanceof StaleExtraction) return false;
      throw error;
    }
  }

  private *projectionRows(
    runId: string,
    graph: ArtifactDigest,
    map: StartingMap,
    descriptor: StartingMap,
    start: number,
  ): Generator<ProjectionRow> {
    const pageSize = 100;
    const elementsByScope = Map.groupBy(map.elements, ({ scopeId }) => scopeId);
    const relationsByScope = Map.groupBy(map.relationships, ({ scopeId }) => scopeId);
    const scopesByParent = Map.groupBy(map.scopes, ({ parentId }) => parentId);
    let remaining = start;
    for (const scope of map.scopes) {
      const elements = elementsByScope.get(scope.id) ?? [];
      const relationships = relationsByScope.get(scope.id) ?? [];
      const size = Math.max(elements.length, relationships.length, 1);
      const pages = Math.ceil(size / pageSize);
      if (remaining >= pages) {
        remaining -= pages;
        continue;
      }
      const children = new Map(
        (scopesByParent.get(scope.id) ?? []).map((child) => [child.id, child]),
      );
      const cursorFor = (offset: number) =>
        offset === 0
          ? ''
          : createHash('sha256')
              .update(JSON.stringify([runId, graph, scope.id, offset]))
              .digest('hex');
      for (let offset = remaining * pageSize; offset < size; offset += pageSize) {
        const pageElements = elements.slice(offset, offset + pageSize);
        const pageScopes = pageElements.flatMap((element) => {
          const child = element.expandableScopeId && children.get(element.expandableScopeId);
          return child ? [child] : [];
        });
        yield {
          page: {
            runId,
            graph,
            scopeId: scope.id,
            cursor: cursorFor(offset),
            nextCursor: offset + pageSize < size ? cursorFor(offset + pageSize) : null,
            payload: {
              ...descriptor,
              scopes: [scope, ...pageScopes],
              elements: pageElements,
              relationships: relationships.slice(offset, offset + pageSize),
            },
          },
        };
      }
      remaining = 0;
    }
    for (let i = remaining; i < map.observations.length; i++) {
      const observation = map.observations[i];
      if (!observation) throw new Error('Missing admitted projection observation.');
      yield {
        claim: {
          runId,
          graph,
          scopeId: observation.scopeId,
          claimId: observation.id,
          observation,
        },
      };
    }
  }

  private hasArtifactDigest(value: unknown, digest: ArtifactDigest): boolean {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex') === digest;
  }

  private matchesStage(
    stage: typeof repositoryMapStage.$inferSelect,
    lease: ExtractionLease,
    graph: ArtifactDigest,
    coverage: ArtifactDigest,
  ): boolean {
    return (
      stage.graph === graph &&
      stage.coverage === coverage &&
      stage.workspaceVersion === lease.workspaceVersion &&
      stage.registry === lease.indexed.registry
    );
  }

  private workspaceBinding(lease: ExtractionLease) {
    const { run } = lease.indexed;
    return and(
      eq(architectureWorkspace.id, run.workspaceId),
      eq(architectureWorkspace.version, lease.workspaceVersion),
      eq(architectureWorkspace.initialRevision, run.source.commit),
      eq(architectureWorkspace.repositoryId, run.source.sourceCodeRepository.id),
      isNull(architectureWorkspace.currentRevision),
    );
  }

  private active(lease: ExtractionLease) {
    return and(
      eq(repositoryExtraction.runId, lease.indexed.run.runId),
      eq(repositoryExtraction.registryDigest, lease.indexed.registry),
      eq(repositoryExtraction.leaseToken, lease.fence),
      gt(repositoryExtraction.leaseExpiresAt, Date.now()),
      isNull(repositoryExtraction.completedAt),
    );
  }
}
