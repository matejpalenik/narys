import { and, asc, eq, or, sql } from 'drizzle-orm';
import type { CommitIntegration, MergePublicationWriter } from '../../application/merge-ports';
import { ArchitectureWorkspace } from '../../domain/architecture-workspace';
import type { StartingMap } from '../../domain/observations';
import type { NarysDatabase, NarysTransaction } from '../adapters/sqlite/database-sqlite';
import {
  architecturePublication,
  architectureWorkspace,
  mergeIntegration,
} from '../adapters/sqlite/schema-sqlite';
import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';
import { SqliteMergeListings } from '../stores/merge-listings-sqlite';
import { SqliteMergeStore } from '../stores/merge-store-sqlite';

class PublicationConflict extends Error {}

/** Writes accepted merge comparisons and continuous area maps with the job outcome. */
export class SqliteMergePublicationWriter implements MergePublicationWriter {
  constructor(private readonly db: NarysDatabase) {}

  /** Atomically commits pinned evidence, comparison, job outcome and any continuous map advancement. */
  commitPublication(input: CommitIntegration): 'saved' | 'conflict' | 'lease-lost' {
    const { lease, transition, presentation, recordedChecks, expectedVersion, now } = input;
    try {
      return this.db.transaction(
        (tx) => {
          const row = tx
            .select()
            .from(mergeIntegration)
            .where(SqliteMergeStore.activeAnalysis(lease, now))
            .get();
          if (row === undefined) return 'lease-lost';
          const workspace = tx
            .select()
            .from(architectureWorkspace)
            .where(eq(architectureWorkspace.id, lease.workspaceId))
            .get();
          if (
            workspace?.currentRevision == null ||
            workspace.version !== expectedVersion ||
            row.before !== transition.revisions.before ||
            row.after !== transition.revisions.after ||
            row.integration.attribution.kind !== lease.integration.attribution.kind ||
            (lease.recheck !== undefined &&
              (row.afterMap?.needsRecheck !== true ||
                row.beforeMap === null ||
                workspace.currentRevision !== row.before)) ||
            (presentation !== undefined &&
              (presentation.entry.id !== row.id ||
                presentation.entry.revisions.before !== row.before ||
                presentation.entry.revisions.after !== row.after))
          )
            return 'conflict';
          const complete = transition.advancesMap;
          const preserved = lease.recheck === undefined ? null : row.afterMap;
          // An enriched comparison can have been checked against an older isolated preview.
          const checkedAgainst =
            complete &&
            workspace.currentRevision === row.before &&
            lease.comparisonBefore === undefined
              ? row.before
              : null;
          tx.update(mergeIntegration)
            .set({
              beforeMap: preserved === null ? transition.analysis.before : row.beforeMap,
              afterMap: {
                focused: preserved?.focused ?? transition.analysis.after,
                area: transition.analysis.areaAfter ?? transition.analysis.after,
                checkedAgainst,
                analyzedAttribution: row.integration.attribution.kind,
                ...(lease.recheck !== undefined && !complete
                  ? { needsRecheck: true as const }
                  : {}),
                ...(recordedChecks === undefined ? {} : { recordedChecks }),
              },
              comparison: preserved === null ? (presentation ?? null) : row.comparison,
              advancesMap: complete,
              status: complete ? 'complete' : 'retry',
              failure: complete
                ? null
                : 'Available source did not establish complete area coverage. Narys will retry.',
              ...(complete ? {} : { nextAttemptAt: SqliteMergeStore.retryAt(lease, now) }),
              leaseToken: null,
              leaseExpiresAt: null,
            })
            .where(eq(mergeIntegration.id, row.id))
            .run();
          SqliteMergeListings.replaceReady(tx, lease.workspaceId);
          this.advanceCoherentMap(tx, workspace, now);
          return 'saved';
        },
        { behavior: 'immediate' },
      );
    } catch (error) {
      if (error instanceof PublicationConflict) return 'conflict';
      throw error;
    }
  }

  private advanceCoherentMap(
    tx: NarysTransaction,
    workspace: typeof architectureWorkspace.$inferSelect,
    now: number,
  ): void {
    let revision = workspace.currentRevision;
    const row = tx
      .select({ payload: architecturePublication.payload })
      .from(architecturePublication)
      .where(
        and(
          eq(architecturePublication.workspaceId, workspace.id),
          revision === null ? sql`0` : eq(architecturePublication.revision, revision),
        ),
      )
      .get();
    if (row === undefined) throw new PublicationConflict();
    const loaded = WorkspacePersistenceMapperSqlite.toLoadedArchitecture(workspace, row.payload);
    let aggregate = loaded.aggregate;
    const seen = new Set<string>();
    for (;;) {
      const currentRevision = revision;
      if (currentRevision === null || seen.has(currentRevision)) break;
      seen.add(currentRevision);
      const next = tx
        .select()
        .from(mergeIntegration)
        .where(
          and(
            eq(mergeIntegration.workspaceId, workspace.id),
            eq(mergeIntegration.before, currentRevision),
            eq(mergeIntegration.status, 'complete'),
            eq(mergeIntegration.advancesMap, true),
            eq(mergeIntegration.superseded, false),
          ),
        )
        .orderBy(asc(mergeIntegration.nextAttemptAt), asc(mergeIntegration.id))
        .get();
      if (next?.beforeMap == null || next.afterMap == null || this.hasUnresolvedInterior(tx, next))
        break;
      if (next.afterMap.checkedAgainst !== currentRevision) {
        tx.update(mergeIntegration)
          .set({
            status: 'queued',
            nextAttemptAt: now,
            afterMap: { ...next.afterMap, needsRecheck: true },
          })
          .where(eq(mergeIntegration.id, next.id))
          .run();
        break;
      }
      const comparison = next.comparison;
      const accepted = aggregate.acceptIntegration(next.integration.revisions, {
        before: next.beforeMap,
        after: next.afterMap.focused,
        areaAfter: next.afterMap.area,
        complete: next.advancesMap,
        changes: comparison?.changes ?? [],
        responsibilityChanges: comparison?.responsibilityChanges ?? [],
        affectedBehavior: comparison?.affectedBehavior ?? [],
      });
      const map = accepted === undefined ? undefined : aggregate.advanceIntegration(accepted);
      if (map === undefined) throw new PublicationConflict();
      this.saveMap(tx, map, now);
      revision = map.commit;
      const restored = ArchitectureWorkspace.restore(aggregate.state, map);
      if (restored === undefined) throw new PublicationConflict();
      aggregate = restored;
    }
    if (revision === workspace.currentRevision) return;
    const updated = tx
      .update(architectureWorkspace)
      .set({
        currentRevision: revision,
        version: workspace.version + 1,
      })
      .where(
        and(
          eq(architectureWorkspace.id, workspace.id),
          eq(architectureWorkspace.version, workspace.version),
        ),
      )
      .run();
    if (updated.changes !== 1) throw new PublicationConflict();
  }

  private hasUnresolvedInterior(
    tx: NarysTransaction,
    interval: typeof mergeIntegration.$inferSelect,
  ): boolean {
    const commits = interval.integration.commits;
    if (commits === undefined || commits.length < 2) return false;
    const boundaries = new Set([interval.before, ...commits]);
    const incomplete = tx
      .select({
        id: mergeIntegration.id,
        before: mergeIntegration.before,
        after: mergeIntegration.after,
      })
      .from(mergeIntegration)
      .where(
        and(
          eq(mergeIntegration.workspaceId, interval.workspaceId),
          eq(mergeIntegration.superseded, false),
          or(
            eq(mergeIntegration.status, 'retry'),
            eq(mergeIntegration.status, 'queued'),
            eq(mergeIntegration.status, 'running'),
          ),
        ),
      )
      .all();
    return incomplete.some(
      ({ id, before, after }) =>
        id !== interval.id && boundaries.has(before) && boundaries.has(after),
    );
  }

  private saveMap(tx: NarysTransaction, map: StartingMap, now: number): void {
    const result = tx
      .insert(architecturePublication)
      .values({
        workspaceId: map.workspaceId,
        revision: map.commit,
        payload: map,
        createdAt: now,
      })
      .onConflictDoNothing()
      .run();
    if (result.changes !== 1) throw new PublicationConflict();
  }
}
