import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, lte, or, sql } from 'drizzle-orm';
import type {
  IntegrationAnalysisLease,
  IntegrationDiscovery,
  IntegrationScanLease,
  MergeOperations,
} from '../../application/merge-ports';
import type { GitHubSignal } from '../../domain/integration';
import type { NarysDatabase, NarysTransaction } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  githubDelivery,
  mergeIntegration,
  mergeScan,
} from '../adapters/sqlite/schema-sqlite';
import { SqliteMergeListings } from './merge-listings-sqlite';
import { leaseDurationMs } from './job-store-sqlite';

const scanIntervalMs = 60_000;
const scanRetryMs = 30_000;
const batchSize = 100;

/** Durable GitHub receipts and leased comparison work for the configured Architecture Workspace. */
export class SqliteMergeStore implements MergeOperations {
  constructor(private readonly db: NarysDatabase) {}

  /** A receipt above the scan watermark is a durable wake-up, including before first setup. */
  recordDelivery(signal: GitHubSignal, now: number): void {
    this.db
      .insert(githubDelivery)
      .values({
        workspaceId: signal.workspaceId,
        deliveryId: signal.deliveryId,
        signal,
        recordedAt: now,
      })
      .onConflictDoNothing()
      .run();
  }

  /** Pins one scan to its branch frontier and the exact batch it is allowed to acknowledge. */
  claimScan(workspaceId: string, now: number): IntegrationScanLease | undefined {
    return this.db.transaction(
      (tx) => {
        const workspace = tx
          .select()
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, workspaceId))
          .get();
        if (workspace?.currentRevision == null) return undefined;
        tx.insert(mergeScan)
          .values({ workspaceId, frontier: workspace.initialRevision, nextScanAt: now })
          .onConflictDoNothing()
          .run();
        const scan = tx
          .select()
          .from(mergeScan)
          .where(eq(mergeScan.workspaceId, workspaceId))
          .get();
        if (scan === undefined || (scan.leaseExpiresAt !== null && scan.leaseExpiresAt > now))
          return undefined;
        if (scan.failure !== null && scan.nextScanAt > now) return undefined;
        const pending = tx
          .select()
          .from(githubDelivery)
          .where(
            and(
              eq(githubDelivery.workspaceId, workspaceId),
              gt(githubDelivery.sequence, scan.watermark),
            ),
          )
          .orderBy(asc(githubDelivery.sequence))
          .limit(batchSize)
          .all();
        if (pending.length === 0 && scan.nextScanAt > now) return undefined;
        const recent = tx
          .select({ signal: githubDelivery.signal })
          .from(githubDelivery)
          .where(
            and(
              eq(githubDelivery.workspaceId, workspaceId),
              lte(githubDelivery.sequence, scan.watermark),
            ),
          )
          .orderBy(desc(githubDelivery.sequence))
          .limit(batchSize)
          .all();
        const known = tx
          .select({ integration: mergeIntegration.integration })
          .from(mergeIntegration)
          .where(
            and(
              eq(mergeIntegration.workspaceId, workspaceId),
              eq(mergeIntegration.superseded, false),
            ),
          )
          .orderBy(desc(mergeIntegration.nextAttemptAt))
          .limit(batchSize)
          .all();
        const token = randomUUID();
        tx.update(mergeScan)
          .set({ leaseToken: token, leaseExpiresAt: now + leaseDurationMs })
          .where(eq(mergeScan.workspaceId, workspaceId))
          .run();
        return {
          workspaceId,
          repositoryId: workspace.repositoryId,
          frontier: scan.frontier,
          token,
          attributionCursor: scan.attributionCursor,
          watermark: pending.at(-1)?.sequence ?? scan.watermark,
          signals: [...pending, ...recent].map(({ signal }) => signal),
          newSignals: pending.map(({ signal }) => signal),
          known: known.map(({ integration }) => integration),
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Records new intervals and advances the scan frontier in the same transaction. */
  finishScan(lease: IntegrationScanLease, discovery: IntegrationDiscovery, now: number): boolean {
    return this.db.transaction(
      (tx) => {
        const updated = tx
          .update(mergeScan)
          .set({
            frontier: discovery.frontier,
            watermark: lease.watermark,
            attributionCursor: discovery.attributionCursor ?? lease.attributionCursor,
            nextScanAt: now + (discovery.gap === undefined ? scanIntervalMs : scanRetryMs),
            leaseToken: null,
            leaseExpiresAt: null,
            failure: discovery.gap ?? null,
          })
          .where(this.activeScan(lease, now))
          .run();
        if (updated.changes !== 1) return false;
        const replacementParents = SqliteMergeListings.replacementParents(
          tx,
          lease.workspaceId,
          discovery.integrations,
        );
        for (const integration of discovery.integrations) {
          const parent = replacementParents.get(integration.revisions.before);
          this.recordIntegration(
            tx,
            lease.workspaceId,
            parent === undefined ? integration : { ...integration, replaces: parent },
            now,
          );
        }
        SqliteMergeListings.discardUnpublished(tx, lease.workspaceId, [
          ...new Set(replacementParents.values()),
        ]);
        SqliteMergeListings.replaceReady(tx, lease.workspaceId);
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  /** Keeps the branch scan retryable without hiding existing maps or comparisons. */
  failScan(lease: IntegrationScanLease, now: number): void {
    this.db
      .update(mergeScan)
      .set({
        nextScanAt: now + scanRetryMs,
        leaseToken: null,
        leaseExpiresAt: null,
        failure: 'Could not verify the tracked branch history. Narys will retry.',
      })
      .where(this.activeScan(lease, now))
      .run();
  }

  /** Claims a due interval without blocking on unrelated, earlier analysis gaps. */
  claimAnalysis(workspaceId: string, now: number): IntegrationAnalysisLease | undefined {
    return this.db.transaction(
      (tx) => {
        const workspace = tx
          .select()
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, workspaceId))
          .get();
        if (workspace?.currentRevision == null) return undefined;
        const row = tx
          .select()
          .from(mergeIntegration)
          .where(
            and(
              eq(mergeIntegration.workspaceId, workspaceId),
              eq(mergeIntegration.superseded, false),
              or(
                and(
                  or(eq(mergeIntegration.status, 'queued'), eq(mergeIntegration.status, 'retry')),
                  lte(mergeIntegration.nextAttemptAt, now),
                ),
                and(
                  eq(mergeIntegration.status, 'running'),
                  lte(mergeIntegration.leaseExpiresAt, now),
                ),
              ),
            ),
          )
          .orderBy(
            asc(mergeIntegration.nextAttemptAt),
            asc(sql`json_extract(${mergeIntegration.integration}, '$.committedAt')`),
            asc(mergeIntegration.id),
          )
          .limit(1)
          .get();
        if (row === undefined) return undefined;
        const token = randomUUID();
        const priorAnalysis = row.afterMap;
        const enrichment =
          row.beforeMap !== null &&
          priorAnalysis?.analyzedAttribution === 'branch' &&
          row.integration.attribution.kind === 'pull-request'
            ? {
                before: row.beforeMap,
                after: priorAnalysis.focused,
                assertions: priorAnalysis.recordedChecks?.assertions ?? [],
              }
            : undefined;
        const recheck =
          workspace.currentRevision === row.before &&
          priorAnalysis?.needsRecheck === true &&
          priorAnalysis.analyzedAttribution === row.integration.attribution.kind
            ? (priorAnalysis.recordedChecks ?? { assertions: [], unresolved: [] })
            : undefined;
        tx.update(mergeIntegration)
          .set({
            status: 'running',
            attempts: row.attempts + 1,
            leaseToken: token,
            leaseExpiresAt: now + leaseDurationMs,
          })
          .where(eq(mergeIntegration.id, row.id))
          .run();
        return {
          id: row.id,
          workspaceId,
          token,
          attempt: row.attempts + 1,
          integration: row.integration,
          repository: {
            id: workspace.repositoryId,
            owner: workspace.repositoryOwner,
            name: workspace.repositoryName,
            url: workspace.repositoryUrl,
          },
          path: workspace.selectedPath,
          ...(recheck === undefined ? {} : { recheck }),
          ...(enrichment === undefined ? {} : { enrichment }),
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Retains a visible gap with a capped retry schedule and releases the active lease. */
  failAnalysis(lease: IntegrationAnalysisLease, reason: string, now: number): void {
    this.db
      .update(mergeIntegration)
      .set({
        status: 'retry',
        nextAttemptAt: SqliteMergeStore.retryAt(lease, now),
        leaseToken: null,
        leaseExpiresAt: null,
        failure: reason,
      })
      .where(SqliteMergeStore.activeAnalysis(lease, now))
      .run();
  }

  private recordIntegration(
    tx: NarysTransaction,
    workspaceId: string,
    integration: typeof mergeIntegration.$inferSelect.integration,
    now: number,
  ): void {
    const { before, after } = integration.revisions;
    const id = createHash('sha256')
      .update(JSON.stringify([workspaceId, before, after]))
      .digest('hex')
      .slice(0, 36);
    const inserted = tx
      .insert(mergeIntegration)
      .values({ id, workspaceId, before, after, integration, nextAttemptAt: now })
      .onConflictDoNothing()
      .run();
    if (inserted.changes === 1) return;
    const row = tx.select().from(mergeIntegration).where(eq(mergeIntegration.id, id)).get();
    if (row === undefined) return;
    if (
      row.integration.attribution.kind !== 'branch' ||
      integration.attribution.kind !== 'pull-request'
    ) {
      if (integration.replaces !== undefined && row.integration.replaces !== integration.replaces) {
        tx.update(mergeIntegration)
          .set({ integration: { ...row.integration, replaces: integration.replaces } })
          .where(eq(mergeIntegration.id, id))
          .run();
      }
      return;
    }
    // Publish the PR label with the checked PR records rather than exposing a partially updated review.
    tx.update(mergeIntegration)
      .set({
        integration,
        ...(row.comparison === null ? {} : { status: 'queued' as const, nextAttemptAt: now }),
      })
      .where(eq(mergeIntegration.id, id))
      .run();
  }

  /** Returns the next eligible retry time for an unsuccessfully completed lease. */
  static retryAt(lease: IntegrationAnalysisLease, now: number): number {
    return now + Math.min(300_000, 30_000 * 2 ** Math.min(lease.attempt - 1, 4));
  }

  private activeScan(lease: IntegrationScanLease, now: number) {
    return and(
      eq(mergeScan.workspaceId, lease.workspaceId),
      eq(mergeScan.frontier, lease.frontier),
      eq(mergeScan.leaseToken, lease.token),
      gt(mergeScan.leaseExpiresAt, now),
    );
  }

  /** Rechecks that a consumer still owns an active analysis lease. */
  static activeAnalysis(lease: IntegrationAnalysisLease, now: number) {
    return and(
      eq(mergeIntegration.workspaceId, lease.workspaceId),
      eq(mergeIntegration.id, lease.id),
      eq(mergeIntegration.superseded, false),
      eq(mergeIntegration.status, 'running'),
      eq(mergeIntegration.leaseToken, lease.token),
      gt(mergeIntegration.leaseExpiresAt, now),
    );
  }
}
