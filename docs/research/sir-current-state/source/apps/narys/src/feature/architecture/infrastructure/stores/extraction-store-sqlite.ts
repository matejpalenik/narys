import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type {
  ExtractionLease,
  ExtractionScope,
  ExtractionStore,
  MappingDiscoveryPage,
  InvestigationFollowUp,
  SaveDispatchCheckpoint,
  ManagedDispatchCheckpoint,
  TaskAttempt,
  PrepareExtractionPublication,
  SaveInvestigationCheckpoint,
} from '../../application/extraction-ports';
import type { ArtifactDigest } from '../../application/repository-analysis';
import { extractionPathCoverageGroups } from '../../application/extraction-ports';
import { AnalysisPhase, AnalysisScopeStatus } from '../../domain/repository-analysis';
import { RepositoryMappingBudget } from '../../domain/repository-mapping';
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
  repositoryMappingProject,
  repositoryMappingRegion,
  repositoryMappingWork,
  repositoryMappingGap,
  repositoryMappingProviderBlock,
  repositoryCoverageEntry,
  repositoryMapPublication,
  repositoryMapClaim,
  repositoryMapPage,
  repositoryMapStage,
} from '../adapters/sqlite/schema-sqlite';
import { SqliteRepositoryAnalysisStore } from './repository-analysis-store-sqlite';
import { SqliteMappingComposition } from './mapping-composition-sqlite';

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

  /** Advances the private canonical graph while the pinned workspace and lease are current. */
  composePage(...input: Parameters<NonNullable<ExtractionStore['composePage']>>) {
    return new SqliteMappingComposition(this.db, (tx, lease) => this.isCurrent(tx, lease)).advance(
      ...input,
    );
  }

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
        const mapping = extraction?.mappingDiscovery;
        const ready = mapping?.cursor === null ? this.nextProject(tx, run.id) : undefined;
        return {
          indexed,
          fence,
          workspaceVersion: workspace.version,
          scopes: mapping
            ? ready && ready.dueAt <= now
              ? [this.withPendingWork(tx, run.id, ready.checkpoint)]
              : []
            : (extraction?.scopes ?? null),
          ...(mapping && { mapping: { cursor: mapping.cursor, nextDueAt: ready?.dueAt ?? null } }),
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Commits the discovery page, source ownership, and next cursor in one fenced write. */
  saveDiscovery(lease: ExtractionLease, page: MappingDiscoveryPage, now: number): boolean {
    const runId = lease.indexed.run.runId;
    return this.db.transaction(
      (tx) => {
        if (!this.isCurrent(tx, lease)) return false;
        if (page.scope) {
          const checkpoint = { ...page.scope };
          delete checkpoint.pendingPaths;
          if (checkpoint.investigationProgress) {
            const cursor = { ...checkpoint.investigationProgress };
            delete cursor.followUps;
            checkpoint.investigationProgress = cursor;
          }
          this.writeProject(tx, runId, { ...checkpoint, policyChecked: true }, now);
        }
        if (page.owner && page.work?.length) {
          const projectId = page.owner;
          tx.insert(repositoryMappingWork)
            .values(
              page.work.map((followUp, offset) => ({
                runId,
                projectId,
                key: followUp.key,
                pending: true,
                ordinal: (page.workOffset ?? 0) + offset,
                followUp,
              })),
            )
            .run();
        }
        if (page.owner && page.paths.length > 0) {
          const projectId = page.owner;
          tx.insert(repositoryMappingRegion)
            .values(
              page.paths.map((path) => ({
                runId,
                projectId,
                path,
                startByte: 0,
                endByte: -1,
                disposition: 'pending' as const,
              })),
            )
            .run();
          tx.insert(repositoryCoverageEntry)
            .values(
              page.paths.map((path) => ({
                runId,
                groupId: projectId,
                path: GitTreePath.fromText(path),
              })),
            )
            .run();
        }
        const saved =
          tx
            .update(repositoryExtraction)
            .set({
              mappingDiscovery: { cursor: page.next },
              nextAttemptAt: now,
              leaseToken: null,
              leaseExpiresAt: null,
            })
            .where(this.active(lease))
            .run().changes === 1;
        if (!saved) throw new StaleExtraction('Discovery lease expired before commit.');
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  private isCurrent(tx: NarysTransaction, lease: ExtractionLease): boolean {
    return Boolean(
      tx
        .select({ runId: repositoryExtraction.runId })
        .from(repositoryExtraction)
        .innerJoin(architectureWorkspace, this.workspaceBinding(lease))
        .where(this.active(lease))
        .get(),
    );
  }

  private nextProject(tx: NarysTransaction, runId: string) {
    const { id, status, dueAt, checkpoint } = repositoryMappingProject;
    const running = tx
      .select({ id })
      .from(repositoryMappingProject)
      .where(
        and(eq(repositoryMappingProject.runId, runId), eq(status, AnalysisScopeStatus.Running)),
      )
      .limit(64)
      .all().length;
    return tx
      .select({ dueAt, checkpoint })
      .from(repositoryMappingProject)
      .where(
        and(
          eq(repositoryMappingProject.runId, runId),
          running >= 64
            ? eq(status, AnalysisScopeStatus.Running)
            : inArray(status, [AnalysisScopeStatus.Running, AnalysisScopeStatus.Queued]),
        ),
      )
      .orderBy(dueAt, id)
      .limit(1)
      .get();
  }

  private writeProject(
    tx: NarysTransaction,
    runId: string,
    checkpoint: ExtractionScope,
    dueAt: number,
  ) {
    const progress = checkpoint.investigationProgress;
    if (progress?.followUps?.length) {
      for (const [offset, followUp] of progress.followUps.entries()) {
        const next = this.mergeQueuedBinding(tx, runId, checkpoint.id, followUp);
        if (!next) continue;
        tx.insert(repositoryMappingWork)
          .values({
            runId,
            projectId: checkpoint.id,
            key: next.key,
            target: next.bindingTarget,
            ordinal: progress.ordinal * 1000 + offset,
            pending: true,
            followUp: next,
          })
          .onConflictDoUpdate({
            target: [
              repositoryMappingWork.runId,
              repositoryMappingWork.projectId,
              repositoryMappingWork.key,
            ],
            set: { followUp: next },
            setWhere: eq(repositoryMappingWork.pending, true),
          })
          .run();
      }
    }
    const stored = { ...checkpoint };
    if (progress) {
      const cursor = { ...progress };
      delete cursor.followUps;
      stored.investigationProgress = cursor;
    }
    const fields = { status: checkpoint.status, dueAt, checkpoint: stored };
    tx.insert(repositoryMappingProject)
      .values({ runId, id: checkpoint.id, ...fields })
      .onConflictDoUpdate({
        target: [repositoryMappingProject.runId, repositoryMappingProject.id],
        set: fields,
      })
      .run();
  }

  private mergeQueuedBinding(
    tx: NarysTransaction,
    runId: string,
    projectId: string,
    incoming: InvestigationFollowUp,
  ): InvestigationFollowUp | undefined {
    const table = repositoryMappingWork;
    const { bindingTarget, bindingKeys, pathBytes } = incoming;
    if (!bindingTarget || !bindingKeys || !pathBytes) return incoming;
    const target = and(
      eq(table.runId, runId),
      eq(table.projectId, projectId),
      eq(table.target, bindingTarget),
    );
    if (
      tx
        .select({ key: table.key })
        .from(table)
        .where(and(target, eq(table.key, incoming.key)))
        .get()
    )
      return incoming;
    const fresh = bindingKeys.filter(
      (key) =>
        !tx
          .select({ key: table.key })
          .from(table)
          .where(
            and(
              target,
              sql`exists (select 1 from json_each(${table.followUp}, '$.bindingKeys') where value = ${key})`,
            ),
          )
          .limit(1)
          .get(),
    );
    if (fresh.length === 0) return undefined;
    const pathJson = JSON.stringify(pathBytes);
    const pair = tx
      .select({ item: table.followUp })
      .from(table)
      .where(
        and(
          target,
          eq(table.pending, true),
          sql`(select count(*) from json_each(json_patch(json_extract(${table.followUp}, '$.pathBytes'), ${pathJson}))) <= ${RepositoryMappingBudget.paths}`,
          sql`(select sum(value) from json_each(json_patch(json_extract(${table.followUp}, '$.pathBytes'), ${pathJson}))) <= ${RepositoryMappingBudget.bytes}`,
        ),
      )
      .orderBy(table.ordinal, table.key)
      .limit(1)
      .get()?.item;
    const seeds =
      incoming.seeds?.filter(({ id }) => fresh.includes(id.slice('binding-'.length))) ?? [];
    if (!pair) return { ...incoming, bindingKeys: fresh, seeds };
    const bytes = { ...pair.pathBytes, ...pathBytes };
    return {
      ...pair,
      paths: Object.keys(bytes),
      pathBytes: bytes,
      bindingKeys: [...(pair.bindingKeys ?? []), ...fresh],
      seeds: [...(pair.seeds ?? []), ...seeds],
    };
  }

  private mappingScope(
    tx: NarysTransaction,
    runId: string,
    id: string,
  ): ExtractionScope | undefined {
    const scope = tx
      .select({ scope: repositoryMappingProject.checkpoint })
      .from(repositoryMappingProject)
      .where(and(eq(repositoryMappingProject.runId, runId), eq(repositoryMappingProject.id, id)))
      .get()?.scope;
    return scope && this.withPendingWork(tx, runId, scope);
  }

  private withPendingWork(
    tx: NarysTransaction,
    runId: string,
    scope: ExtractionScope,
  ): ExtractionScope {
    if (!scope.investigationProgress) return scope;
    const work = repositoryMappingWork;
    const followUps = tx
      .select({ item: work.followUp })
      .from(work)
      .where(and(eq(work.runId, runId), eq(work.projectId, scope.id), eq(work.pending, true)))
      .orderBy(work.ordinal, work.key)
      .limit(2)
      .all()
      .map(({ item }) => item);
    return {
      ...scope,
      investigationProgress: {
        ...scope.investigationProgress,
        ...(followUps.length > 0 && { followUps }),
      },
    };
  }

  private releaseMapping(tx: NarysTransaction, lease: ExtractionLease, due: number) {
    const next =
      lease.mapping?.cursor === null ? this.nextProject(tx, lease.indexed.run.runId) : undefined;
    return (
      tx
        .update(repositoryExtraction)
        .set({
          nextAttemptAt: next?.dueAt ?? due,
          leaseToken: null,
          leaseExpiresAt: null,
        })
        .where(this.active(lease))
        .run().changes === 1
    );
  }

  /** Releases a lease only after retaining the exact scope checkpoint. */
  save(...[lease, scopes, due]: Parameters<ExtractionStore['save']>): boolean {
    if (lease.mapping)
      return this.db.transaction(
        (tx) => {
          if (!this.isCurrent(tx, lease)) return false;
          for (const scope of scopes ?? [])
            this.writeProject(tx, lease.indexed.run.runId, scope, due);
          return this.releaseMapping(tx, lease, due);
        },
        { behavior: 'immediate' },
      );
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
        const active =
          lease.mapping && current
            ? this.mappingScope(tx, lease.indexed.run.runId, project.id)
            : current?.scopes?.find(({ id }) => id === project.id);
        const progress = active?.investigationProgress;
        if (
          !progress ||
          active?.attempt ||
          progress.plan !== checkpoint.plan ||
          progress.ordinal !== checkpoint.ordinal ||
          progress.sourceOffset !== checkpoint.sourceOffset ||
          (checkpoint.followUpKey !== undefined &&
            progress.followUps?.[0]?.key !== checkpoint.followUpKey)
        )
          return false;
        if (lease.mapping && active) {
          this.writeProject(
            tx,
            lease.indexed.run.runId,
            {
              ...active,
              investigationProgress: { ...progress, preparation: checkpoint },
            },
            Math.min(active.retryAt ?? 0, active.deadline || Infinity),
          );
          return true;
        }
        const scopes = current?.scopes?.map((item) =>
          item.id === project.id
            ? {
                ...item,
                investigationProgress: { ...progress, preparation: checkpoint },
              }
            : item,
        );
        return Boolean(
          scopes &&
          tx.update(repositoryExtraction).set({ scopes }).where(this.active(lease)).run()
            .changes === 1,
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
        const scopes =
          lease.mapping && current
            ? [
                this.mappingScope(
                  tx,
                  lease.indexed.run.runId,
                  attempt.investigation?.projectScopeId ?? attempt.scopeId,
                ),
              ]
            : current?.scopes;
        if (
          !scopes?.some((scope) => {
            const saved = scope?.attempt;
            return (
              saved?.attemptId === attempt.attemptId &&
              saved.request === attempt.request &&
              saved.scopeId === attempt.scopeId
            );
          })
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
    const continuing = new Set(
      outcome.continuedInvestigations?.flatMap(({ seed, kind, seeds }) =>
        kind === 'binding' ? [] : (seeds?.map(({ path }) => path) ?? [seed]),
      ),
    );
    if ([...continuing].some((path) => !analyzedPaths.includes(path))) return false;
    const pending = new Set(continuing);
    const seedPaths = new Map(assignment?.seeds?.map(({ id, path }) => [id, path]));
    const terminalReasons = new Set(
      outcome.dispositions?.flatMap(({ seedId, kind, reason }) =>
        kind === 'gap' ? [JSON.stringify([seedPaths.get(seedId), reason])] : [],
      ),
    );
    if (assignment?.nextSourceByteOffset !== undefined && !assignment.followUp)
      for (const { path, endByte } of assignment.ranges ?? [])
        if (endByte === assignment.nextSourceByteOffset) pending.add(path);
    for (const work of scopes.find(({ id }) => id === project.id)?.investigationProgress
      ?.followUps ?? [])
      if (work.kind === 'continuation') {
        for (const path of work.seeds?.map(({ path }) => path) ?? [work.seed]) pending.add(path);
      }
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
        const cursor = (
          lease.mapping && active
            ? this.mappingScope(tx, run.runId, project.id)
            : active?.scopes?.find(({ id }) => id === project.id)
        )?.investigationProgress;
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
        if (continued?.kind === 'continuation') {
          for (const path of continued.seeds?.map(({ path }) => path) ?? [continued.seed])
            affected.add(path);
        }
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
        for (const group of extractionPathCoverageGroups(id, pathCoverage ?? [])) {
          const terminal = group.paths.filter(
            (path) =>
              group.binding ||
              !continuing.has(path) ||
              terminalReasons.has(JSON.stringify([path, group.reason])),
          );
          if (terminal.length === 0) continue;
          tx.insert(repositoryCoverageEntry)
            .values(
              terminal.map((path) => ({
                runId: run.runId,
                groupId: group.id,
                path: GitTreePath.fromText(path),
              })),
            )
            .onConflictDoNothing()
            .run();
        }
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
        if (lease.mapping) {
          if (continued?.key)
            tx.update(repositoryMappingWork)
              .set({ pending: false })
              .where(
                and(
                  eq(repositoryMappingWork.runId, run.runId),
                  eq(repositoryMappingWork.projectId, project.id),
                  eq(repositoryMappingWork.key, continued.key),
                ),
              )
              .run();
          const reasons = [
            ...(expired ? [[`${id}:deadline`, outcome.reason] as const] : []),
            ...gaps.map(({ reason }) => [`${id}:${reason}`, reason] as const),
            ...extractionPathCoverageGroups(id, pathCoverage ?? []).map(
              ({ id, reason }) => [id, reason] as const,
            ),
            [id, outcome.reason] as const,
          ];
          for (const [groupId, reason] of reasons)
            if (reason)
              tx.insert(repositoryMappingGap)
                .values({
                  runId: run.runId,
                  projectId: project.id,
                  groupId,
                  reason,
                  ordinal: expected.ordinal,
                })
                .onConflictDoNothing()
                .run();
          for (const path of disposedPaths) {
            const opened = assignment?.ownedRanges?.some((range) => range.path === path);
            const row = and(
              eq(repositoryMappingRegion.runId, run.runId),
              eq(repositoryMappingRegion.projectId, project.id),
              eq(repositoryMappingRegion.path, path),
              eq(repositoryMappingRegion.endByte, -1),
            );
            if (opened) tx.delete(repositoryMappingRegion).where(row).run();
            else
              tx.update(repositoryMappingRegion)
                .set({
                  disposition: outcome.status === AnalysisScopeStatus.Checked ? 'checked' : 'gap',
                  reason: outcome.reason,
                })
                .where(row)
                .run();
          }
          const completedRanges =
            continued?.kind === 'continuation' && !assignment?.ranges && !attempt?.projectSessionKey
              ? tx
                  .select({ range: repositoryMappingRegion.range })
                  .from(repositoryMappingRegion)
                  .where(
                    and(
                      eq(repositoryMappingRegion.runId, run.runId),
                      eq(repositoryMappingRegion.projectId, project.id),
                      eq(repositoryMappingRegion.path, continued.seed),
                      eq(repositoryMappingRegion.disposition, 'pending'),
                    ),
                  )
                  .limit(1)
                  .all()
                  .flatMap(({ range }) => (range ? [range] : []))
              : (assignment?.ownedRanges ?? assignment?.ranges ?? []);
          for (const range of completedRanges) {
            const reason =
              gaps.find(({ path }) => path === range.path)?.reason ??
              pathCoverage?.find(
                ({ path, binding, reason }) =>
                  path === range.path &&
                  !binding &&
                  (!continuing.has(path) || terminalReasons.has(JSON.stringify([path, reason]))),
              )?.reason ??
              (outcome.status === AnalysisScopeStatus.Failed ||
              (!pathCoverage?.length &&
                outcome.status !== AnalysisScopeStatus.Checked &&
                terminalPaths.includes(range.path))
                ? outcome.reason
                : null);
            const disposition = reason
              ? ('gap' as const)
              : continuing.has(range.path)
                ? ('pending' as const)
                : ('checked' as const);
            const value = {
              runId: run.runId,
              projectId: project.id,
              ...range,
              range,
              disposition,
              reason,
            };
            const sameRange = and(
              eq(repositoryMappingRegion.runId, run.runId),
              eq(repositoryMappingRegion.path, range.path),
              eq(repositoryMappingRegion.startByte, range.startByte),
              eq(repositoryMappingRegion.endByte, range.endByte),
            );
            const existing = tx.select().from(repositoryMappingRegion).where(sameRange).get();
            if (
              existing &&
              (existing.projectId !== project.id || existing.range?.fileSha256 !== range.fileSha256)
            )
              throw new Error('Primary source region changed ownership or pinned bytes.');
            const slices = (outcome.continuedInvestigations ?? [])
              .flatMap((work) =>
                work.kind === 'continuation'
                  ? (work.ranges ?? []).filter(({ path }) => path === range.path)
                  : [],
              )
              .sort((left, right) => left.startByte - right.startByte);
            if (
              disposition === 'pending' &&
              slices.length > 1 &&
              slices[0]?.startByte === range.startByte &&
              slices.at(-1)?.endByte === range.endByte &&
              slices.every(
                (slice, index) =>
                  slice.fileSha256 === range.fileSha256 &&
                  (index === 0 || slice.startByte === slices[index - 1]?.endByte),
              )
            ) {
              if (existing?.disposition === 'pending')
                tx.delete(repositoryMappingRegion).where(sameRange).run();
              tx.insert(repositoryMappingRegion)
                .values(
                  slices.map((slice) => ({
                    ...value,
                    ...slice,
                    range: slice,
                  })),
                )
                .onConflictDoNothing()
                .run();
              continue;
            }
            if (!existing) tx.insert(repositoryMappingRegion).values(value).run();
            else if (existing.disposition === 'pending')
              tx.update(repositoryMappingRegion)
                .set({ disposition, reason })
                .where(sameRange)
                .run();
          }
          const next = scopes.find(({ id }) => id === project.id);
          if (!next) throw new Error('Mapping project checkpoint is missing.');
          const gap = repositoryMappingGap;
          const entry = repositoryCoverageEntry;
          const reason =
            next.investigationProgress?.initialGap ??
            tx
              .select({ reason: gap.reason })
              .from(gap)
              .where(
                and(
                  eq(gap.runId, run.runId),
                  eq(gap.projectId, project.id),
                  sql`exists (select 1 from ${entry} where ${entry.runId} = ${gap.runId} and ${entry.groupId} = ${gap.groupId})`,
                ),
              )
              .orderBy(gap.ordinal, gap.groupId)
              .limit(1)
              .get()?.reason ??
            null;
          const ready =
            next.status === AnalysisScopeStatus.Queued ||
            next.status === AnalysisScopeStatus.Running;
          this.writeProject(
            tx,
            run.runId,
            {
              ...next,
              ...(next.investigationProgress && {
                investigationProgress: { ...next.investigationProgress, firstGap: reason },
              }),
              ...(!ready && {
                reason,
                status: !reason
                  ? AnalysisScopeStatus.Checked
                  : next.status === AnalysisScopeStatus.Checked
                    ? AnalysisScopeStatus.Unresolved
                    : next.status,
              }),
            },
            nextDueAt,
          );
          return this.releaseMapping(tx, lease, nextDueAt);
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

  /** Reads checked decision receipts under the active project and lease. */
  singleSessionWork(
    ...[lease, project]: Parameters<NonNullable<ExtractionStore['singleSessionWork']>>
  ) {
    if (
      !this.db
        .select({ id: repositoryExtraction.runId })
        .from(repositoryExtraction)
        .where(this.active(lease))
        .get()
    )
      return undefined;
    const db = this.db;
    return {
      *checkedDecisionArtifacts() {
        const { runId, projectScopeId, ordinal, outcome } = repositoryExtractionInvestigation;
        let after = -1;
        for (;;) {
          const page = db
            .select({ ordinal, outcome })
            .from(repositoryExtractionInvestigation)
            .where(
              and(
                eq(runId, lease.indexed.run.runId),
                eq(projectScopeId, project.id),
                gt(ordinal, after),
              ),
            )
            .orderBy(ordinal)
            .limit(64)
            .all();
          for (const { outcome } of page)
            if (outcome.decisionArtifact) yield outcome.decisionArtifact;
          const last = page.at(-1);
          if (!last || page.length < 64) return;
          after = last.ordinal;
        }
      },
    };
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
