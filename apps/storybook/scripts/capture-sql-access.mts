import { strict as assert } from 'node:assert';
import { SqlAccess, type SqlAccessResult } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import type { Snapshot } from '@narys/semantic-model';
import { captureSources } from './capture-sources.mts';

/** Replays only established table and statement records. SQL classification belongs to the engine. */
export async function captureSqlAccess(snapshot: Snapshot, files: ReadonlyMap<string, Buffer>) {
  const control = new StructureReadBudget({
    statements: 5000,
    rows: 100000,
    items: 500000,
    bytes: 50000000,
    timeoutMs: 30000,
  });
  const reader = new InMemoryStructureFacts(snapshot, control);
  const results: SqlAccessResult[] = [];
  const selected = new Set<string>();
  for (const record of snapshot.records) {
    if (record.kind !== 'sql_database.Table') continue;
    const query = {
      snapshotId: snapshot.snapshotId,
      targetId: record.id,
      context: { kind: 'contextless' },
    } as const;
    const result = await SqlAccess.read(reader, query, control);
    if (result.kind !== 'ready') throw Error(result.reason);
    assert.deepEqual(result.value, SqlAccess.project(snapshot, query));
    selected.add(record.id);
    results.push(result.value);
    for (const entry of [...result.value.reads, ...result.value.writes])
      selected.add(entry.statementId);
  }
  assert(results.length, 'Missing supported SQL relations');
  // Every reverse lookup must also have the same witness in the statement's data scene.
  const accesses = results.flatMap((result) => [...result.reads, ...result.writes]);
  const sources = captureSources(snapshot, files, selected, (id, scene) => {
    const contributions = scene.edges.flatMap((edge) =>
      edge.kind === 'relation' && edge.family === 'effect' ? edge.contributions : [],
    );
    for (const { contribution } of accesses.filter((site) => site.statementId === id)) {
      const { witness } = contribution;
      assert(witness.kind === 'qualified');
      const match = contributions.find(
        (candidate) =>
          candidate.sourceId === id &&
          candidate.targetId === contribution.targetId &&
          candidate.witness.kind === 'qualified' &&
          candidate.witness.recordId === witness.recordId,
      );
      assert(match && match.modality === 'potential-effect', 'Missing forward SQL effect');
      assert.deepEqual(match.witness, witness);
      assert.deepEqual(match.qualifierIds, contribution.qualifierIds);
    }
  });
  return { results, sources };
}
