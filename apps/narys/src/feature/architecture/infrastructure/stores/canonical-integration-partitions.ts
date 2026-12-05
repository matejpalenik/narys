import { and, eq, inArray, sql } from 'drizzle-orm';
import type { IntegrationRevisions, TrackedIntegration } from '../../domain/integration';
import type { NarysTransaction } from '../adapters/sqlite/database-sqlite';
import { mergeIntegration } from '../adapters/sqlite/canonical-schema-sqlite';

interface PartitionInterval {
  readonly revisions: IntegrationRevisions;
  readonly attributed: boolean;
}

/** Tracks complete partitions of an older ambiguous listing without discarding its saved comparison. */
export class CanonicalIntegrationPartitions {
  private constructor() {}

  static replacementParents(
    tx: Pick<NarysTransaction, 'select' | 'update'>,
    workspaceId: string,
    proposed: readonly TrackedIntegration[],
  ): ReadonlyMap<string, string> {
    const branchRows = tx
      .select()
      .from(mergeIntegration)
      .where(
        and(eq(mergeIntegration.workspaceId, workspaceId), eq(mergeIntegration.superseded, false)),
      )
      .all()
      .filter(({ integration }) => integration.attribution.kind === 'branch');
    const intervals = proposed.map(({ revisions, attribution }) => ({
      revisions,
      attributed: attribution.kind === 'pull-request',
    }));
    const parents = new Map<string, string>();
    for (const branch of branchRows) {
      for (const before of this.completePartition(intervals, branch.before, branch.after)) {
        parents.set(before, branch.id);
      }
    }
    return parents;
  }

  /** Cancels overlapping provisional work before it can publish when its exact partition is known. */
  static discardUnpublished(
    tx: Pick<NarysTransaction, 'select' | 'update'>,
    workspaceId: string,
    ids: readonly string[],
  ): void {
    if (ids.length === 0) return;
    tx.update(mergeIntegration)
      .set({ superseded: true })
      .where(
        and(
          eq(mergeIntegration.workspaceId, workspaceId),
          inArray(mergeIntegration.id, ids),
          sql`NOT EXISTS (SELECT 1 FROM sir_comparison c
            WHERE c.workspace_id = ${mergeIntegration.workspaceId} AND c.integration_id = ${mergeIntegration.id})`,
        ),
      )
      .run();
  }

  static replaceReady(tx: Pick<NarysTransaction, 'select' | 'update'>, workspaceId: string): void {
    const rows = tx
      .select({
        id: mergeIntegration.id,
        before: mergeIntegration.before,
        after: mergeIntegration.after,
        integration: mergeIntegration.integration,
        compared: sql<number>`EXISTS (SELECT 1 FROM sir_comparison c
          WHERE c.workspace_id = ${mergeIntegration.workspaceId} AND c.integration_id = ${mergeIntegration.id})`,
      })
      .from(mergeIntegration)
      .where(
        and(eq(mergeIntegration.workspaceId, workspaceId), eq(mergeIntegration.superseded, false)),
      )
      .all();
    const parts = new Map<string, typeof rows>();
    for (const row of rows) {
      const parent = row.integration.replaces;
      if (row.compared !== 1 || parent === undefined) continue;
      const group = parts.get(parent) ?? [];
      group.push(row);
      parts.set(parent, group);
    }
    for (const [parent, complete] of parts) {
      const coarse = rows.find(({ id }) => id === parent);
      if (coarse === undefined) continue;
      const intervals = complete.map(({ integration }) => ({
        revisions: integration.revisions,
        attributed: integration.attribution.kind === 'pull-request',
      }));
      if (this.completePartition(intervals, coarse.before, coarse.after).length > 1) {
        tx.update(mergeIntegration)
          .set({ superseded: true })
          .where(
            and(eq(mergeIntegration.workspaceId, workspaceId), eq(mergeIntegration.id, coarse.id)),
          )
          .run();
      }
    }
  }

  private static completePartition(
    intervals: readonly PartitionInterval[],
    before: string,
    after: string,
  ): readonly string[] {
    const outgoing = new Map<string, PartitionInterval[]>();
    for (const interval of intervals) {
      const from = interval.revisions.before;
      const existing = outgoing.get(from) ?? [];
      existing.push(interval);
      outgoing.set(from, existing);
    }
    const visited = new Set<string>();
    let cursor = before;
    let hasNamedPullRequest = false;
    while (cursor !== after && !visited.has(cursor)) {
      visited.add(cursor);
      const candidates = outgoing.get(cursor);
      const next = candidates?.length === 1 ? candidates[0] : undefined;
      if (next === undefined) return [];
      hasNamedPullRequest ||= next.attributed;
      cursor = next.revisions.after;
    }
    return cursor === after && visited.size > 1 && hasNamedPullRequest ? [...visited] : [];
  }
}
