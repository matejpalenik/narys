import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, lte, sql } from 'drizzle-orm';
import type { IntegrationDiscovery, IntegrationScanLease } from '../../application/merge-ports';
import type { GitHubSignal } from '../../domain/integration';
import {
  PostgresDatabase,
  type NarysDatabase,
  type NarysTransaction,
} from '../adapters/postgres/database-postgres';
import {
  architectureWorkspace,
  githubDelivery,
  mergeIntegration,
  mergeScan,
} from '../adapters/postgres/canonical-schema-postgres';
import { PostgresQuery } from '../adapters/postgres/postgres-query';
import { CanonicalIntegrationPartitions } from './canonical-integration-partitions';
const leaseDurationMs = 120_000;

const scanIntervalMs = 60_000;
const scanRetryMs = 30_000;
const batchSize = 100;

/** Durable GitHub receipts and leased branch discovery for the configured Architecture Workspace. */
export class PostgresIntegrationDiscoveryStore {
  readonly #db: NarysDatabase;

  public constructor(db: NarysDatabase) {
    this.#db = db;
  }

  /** A receipt above the scan watermark is a durable wake-up, including before first setup. */
  public async recordDelivery(signal: GitHubSignal, now: number): Promise<void> {
    await PostgresDatabase.transaction(this.#db, async (tx) => {
      // A scan watermark must never skip a delivery whose lower sequence commits later.
      await PostgresQuery.lockWorkspace(tx, signal.workspaceId);
      await tx
        .insert(githubDelivery)
        .values({
          workspaceId: signal.workspaceId,
          deliveryId: signal.deliveryId,
          signal,
          recordedAt: now,
        })
        .onConflictDoNothing();
    });
  }

  /** Pins one scan to its branch frontier and the exact batch it is allowed to acknowledge. */
  public async claimScan(
    workspaceId: string,
    now: number,
  ): Promise<IntegrationScanLease | undefined> {
    return PostgresDatabase.transaction(this.#db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, workspaceId);
      const [workspace] = await tx
        .select()
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, workspaceId))
        .limit(1);
      if (workspace === undefined) return undefined;
      const canonical = await PostgresQuery.first<{ active: string | null }>(
        tx,
        sql`
          SELECT active_snapshot_pk AS active FROM sir_workspace_head WHERE workspace_id = ${workspaceId}`,
      );
      if (canonical?.active == null) return undefined;
      await tx
        .insert(mergeScan)
        .values({ workspaceId, frontier: workspace.initialRevision, nextScanAt: now })
        .onConflictDoNothing();
      const [scan] = await tx
        .select()
        .from(mergeScan)
        .where(eq(mergeScan.workspaceId, workspaceId))
        .limit(1);
      if (scan === undefined || (scan.leaseExpiresAt !== null && scan.leaseExpiresAt > now))
        return undefined;
      if (scan.failure !== null && scan.nextScanAt > now) return undefined;
      const pending = await tx
        .select()
        .from(githubDelivery)
        .where(
          and(
            eq(githubDelivery.workspaceId, workspaceId),
            gt(githubDelivery.sequence, scan.watermark),
          ),
        )
        .orderBy(asc(githubDelivery.sequence))
        .limit(batchSize);
      if (pending.length === 0 && scan.nextScanAt > now) return undefined;
      const recent = await tx
        .select({ signal: githubDelivery.signal })
        .from(githubDelivery)
        .where(
          and(
            eq(githubDelivery.workspaceId, workspaceId),
            lte(githubDelivery.sequence, scan.watermark),
          ),
        )
        .orderBy(desc(githubDelivery.sequence))
        .limit(batchSize);
      const known = await tx
        .select({ integration: mergeIntegration.integration })
        .from(mergeIntegration)
        .where(
          and(
            eq(mergeIntegration.workspaceId, workspaceId),
            eq(mergeIntegration.superseded, false),
          ),
        )
        .orderBy(desc(mergeIntegration.discoveredAt))
        .limit(batchSize);
      const token = randomUUID();
      await tx
        .update(mergeScan)
        .set({ leaseToken: token, leaseExpiresAt: now + leaseDurationMs })
        .where(eq(mergeScan.workspaceId, workspaceId));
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
    });
  }

  /** Records new intervals and advances the scan frontier in the same transaction. */
  public async finishScan(
    lease: IntegrationScanLease,
    discovery: IntegrationDiscovery,
    now: number,
  ): Promise<boolean> {
    return PostgresDatabase.transaction(this.#db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, lease.workspaceId);
      const updated = await tx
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
        .where(this.#activeScan(lease, now));
      if (updated.rowCount !== 1) return false;
      const replacementParents = await CanonicalIntegrationPartitions.replacementParents(
        tx,
        lease.workspaceId,
        discovery.integrations,
      );
      for (const integration of discovery.integrations) {
        const parent = replacementParents.get(integration.revisions.before);
        await this.#recordIntegration(
          tx,
          lease.workspaceId,
          parent === undefined ? integration : { ...integration, replaces: parent },
          now,
        );
      }
      await CanonicalIntegrationPartitions.discardUnpublished(tx, lease.workspaceId, [
        ...new Set(replacementParents.values()),
      ]);
      return true;
    });
  }

  /** Keeps the branch scan retryable without hiding existing maps or comparisons. */
  public async failScan(lease: IntegrationScanLease, now: number): Promise<void> {
    await this.#db
      .update(mergeScan)
      .set({
        nextScanAt: now + scanRetryMs,
        leaseToken: null,
        leaseExpiresAt: null,
        failure: 'Could not verify the tracked branch history. Narys will retry.',
      })
      .where(this.#activeScan(lease, now));
  }

  async #recordIntegration(
    tx: NarysTransaction,
    workspaceId: string,
    integration: typeof mergeIntegration.$inferSelect.integration,
    now: number,
  ): Promise<void> {
    const { before, after } = integration.revisions;
    const id = createHash('sha256')
      .update(JSON.stringify([workspaceId, before, after]))
      .digest('hex')
      .slice(0, 36);
    const inserted = await tx
      .insert(mergeIntegration)
      .values({ id, workspaceId, before, after, integration, discoveredAt: now })
      .onConflictDoNothing();
    if (inserted.rowCount === 1) return;
    const [row] = await tx
      .select()
      .from(mergeIntegration)
      .where(eq(mergeIntegration.id, id))
      .limit(1);
    if (row === undefined) return;
    if (
      row.integration.attribution.kind === 'pull-request' &&
      integration.attribution.kind === 'pull-request' &&
      row.integration.attribution.number === integration.attribution.number &&
      row.integration.comparisonRevisions === undefined &&
      integration.comparisonRevisions !== undefined
    ) {
      await tx
        .update(mergeIntegration)
        .set({
          integration: { ...row.integration, comparisonRevisions: integration.comparisonRevisions },
        })
        .where(eq(mergeIntegration.id, id));
    }
    if (
      row.integration.attribution.kind !== 'branch' ||
      integration.attribution.kind !== 'pull-request'
    ) {
      if (integration.replaces !== undefined && row.integration.replaces !== integration.replaces) {
        await tx
          .update(mergeIntegration)
          .set({ integration: { ...row.integration, replaces: integration.replaces } })
          .where(eq(mergeIntegration.id, id));
      }
      return;
    }
    await tx.update(mergeIntegration).set({ integration }).where(eq(mergeIntegration.id, id));
  }

  #activeScan(lease: IntegrationScanLease, now: number) {
    return and(
      eq(mergeScan.workspaceId, lease.workspaceId),
      eq(mergeScan.frontier, lease.frontier),
      eq(mergeScan.leaseToken, lease.token),
      gt(mergeScan.leaseExpiresAt, now),
    );
  }
}
