import { strict as assert } from 'node:assert';
import { DirectCallers, type DirectCallerResult } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import type { Snapshot } from '@narys/semantic-model';

import { captureSources } from './capture-sources.mts';

type Files = ReadonlyMap<string, Buffer>;

// Capture real engine answers and exact inspector reads. The browser only replays these fixtures.
export async function captureCallers(
  snapshot: Snapshot,
  files: Files,
  targets?: ReadonlySet<string>,
) {
  const control = new StructureReadBudget({
    statements: 5000,
    rows: 100000,
    items: 500000,
    bytes: 50000000,
    timeoutMs: 30000,
  });
  const reader = new InMemoryStructureFacts(snapshot, control);
  const context = { kind: 'contextless' } as const;
  const { snapshotId } = snapshot;
  const results: DirectCallerResult[] = [];
  const selected = new Set<string>();
  for (const record of snapshot.records) {
    if (record.kind !== 'Callable' || (targets && !targets.has(record.id))) continue;
    const query = { targetId: record.id, snapshotId, context };
    const result = await DirectCallers.read(reader, query, control);
    if (result.kind !== 'ready') throw Error(result.reason);
    assert.deepEqual(result.value, DirectCallers.project(snapshot, query));
    results.push(result.value);
    selected.add(record.id);
    for (const caller of result.value.callers) {
      selected.add(caller.id);
      for (const site of caller.sites) selected.add(site.id);
    }
  }
  if (targets) assert.equal(results.length, targets.size, 'Stale map selection');
  return { results, sources: captureSources(snapshot, files, selected) };
}
