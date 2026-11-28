import { and, eq, isNotNull } from 'drizzle-orm';
import type { TrackedIntegration } from '../../domain/integration';
import type { NarysTransaction } from '../adapters/sqlite/database-sqlite';
import { mergeIntegration } from '../adapters/sqlite/schema-sqlite';

/** Tracks complete PR partitions of an older ambiguous listing without discarding its saved comparison. */
export class SqliteMergeListings {
  private constructor() {}

  static replacementParents(
    tx: NarysTransaction,
    workspaceId: string,
    proposed: readonly TrackedIntegration[],
  ): ReadonlyMap<string, string> {
    const branchRows = tx
      .select()
      .from(mergeIntegration)
      .where(
        and(
          eq(mergeIntegration.workspaceId, workspaceId),
          eq(mergeIntegration.superseded, false),
          isNotNull(mergeIntegration.comparison),
        ),
      )
      .all()
      .filter(({ integration }) => integration.attribution.kind === 'branch');
    const byBefore = new Map(
      proposed
        .filter(({ attribution }) => attribution.kind === 'pull-request')
        .map(({ revisions }) => [revisions.before, revisions.after]),
    );
    const parents = new Map<string, string>();
    for (const branch of branchRows) {
      for (const before of this.completePartition(byBefore, branch.before, branch.after)) {
        parents.set(before, branch.id);
      }
    }
    return parents;
  }

  static replaceReady(tx: NarysTransaction, workspaceId: string): void {
    const rows = tx
      .select()
      .from(mergeIntegration)
      .where(
        and(eq(mergeIntegration.workspaceId, workspaceId), eq(mergeIntegration.superseded, false)),
      )
      .all();
    const parts = new Map<string, typeof rows>();
    for (const row of rows) {
      const parent = row.integration.replaces;
      if (row.status !== 'complete' || parent === undefined) continue;
      const group = parts.get(parent) ?? [];
      group.push(row);
      parts.set(parent, group);
    }
    for (const [parent, complete] of parts) {
      const coarse = rows.find(({ id }) => id === parent);
      if (coarse === undefined || !complete.some(({ comparison }) => comparison !== null)) continue;
      const byBefore = new Map(complete.map(({ before, after }) => [before, after]));
      if (this.completePartition(byBefore, coarse.before, coarse.after).length > 1) {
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
    byBefore: ReadonlyMap<string, string>,
    before: string,
    after: string,
  ): readonly string[] {
    const visited = new Set<string>();
    let cursor = before;
    while (cursor !== after && !visited.has(cursor)) {
      visited.add(cursor);
      const next = byBefore.get(cursor);
      if (next === undefined) return [];
      cursor = next;
    }
    return cursor === after && visited.size > 1 ? [...visited] : [];
  }
}
