import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, lte, sql } from 'drizzle-orm';
import type { IntegrationDiscovery, IntegrationScanLease } from '../../application/merge-ports';
import type { GitHubSignal } from '../../domain/integration';
import type { NarysDatabase, NarysTransaction } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  githubDelivery,
  mergeIntegration,
  mergeScan,
} from '../adapters/sqlite/canonical-schema-sqlite';
import { CanonicalIntegrationPartitions } from './canonical-integration-partitions';
const leaseDurationMs = 120_000;

const scanIntervalMs = 60_000;
const scanRetryMs = 30_000;
const batchSize = 100;

/** Durable GitHub receipts and leased branch discovery for the configured Architecture Workspace. */
export class SqliteIntegrationDiscoveryStore {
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
        if (workspace === undefined) return undefined;
        const canonical = tx.get<{ active: number | null }>(sql`
          SELECT active_snapshot_pk AS active FROM sir_workspace_head WHERE workspace_id = ${workspaceId}`);
        if (canonical?.active == null) return undefined;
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
          .orderBy(desc(mergeIntegration.discoveredAt))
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
          ...(workspace.trackedBranch === null ? {} : { trackedBranch: workspace.trackedBranch }),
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
        const replacementParents = CanonicalIntegrationPartitions.replacementParents(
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
        CanonicalIntegrationPartitions.discardUnpublished(tx, lease.workspaceId, [
          ...new Set(replacementParents.values()),
        ]);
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
      .values({ id, workspaceId, before, after, integration, discoveredAt: now })
      .onConflictDoNothing()
      .run();
    if (inserted.changes === 1) return;
    const row = tx.select().from(mergeIntegration).where(eq(mergeIntegration.id, id)).get();
    if (row === undefined) return;
    if (
      row.integration.attribution.kind === 'pull-request' &&
      integration.attribution.kind === 'pull-request' &&
      row.integration.attribution.number === integration.attribution.number &&
      row.integration.comparisonRevisions === undefined &&
      integration.comparisonRevisions !== undefined
    ) {
      tx.update(mergeIntegration)
        .set({
          integration: { ...row.integration, comparisonRevisions: integration.comparisonRevisions },
        })
        .where(eq(mergeIntegration.id, id))
        .run();
    }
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
    tx.update(mergeIntegration).set({ integration }).where(eq(mergeIntegration.id, id)).run();
  }

  private activeScan(lease: IntegrationScanLease, now: number) {
    return and(
      eq(mergeScan.workspaceId, lease.workspaceId),
      eq(mergeScan.frontier, lease.frontier),
      eq(mergeScan.leaseToken, lease.token),
      gt(mergeScan.leaseExpiresAt, now),
    );
  }
}
