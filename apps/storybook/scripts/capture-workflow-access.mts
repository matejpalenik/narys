import { strict as assert } from 'node:assert';
import {
  WorkflowAccess,
  type WorkflowAccessQuery,
  type WorkflowAccessResult,
} from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import type { Snapshot } from '@narys/semantic-model';
import { captureSources } from './capture-sources.mts';

/** Record the same entry query for mapped operations or ordinary source callables. */
export async function captureWorkflowAccess(
  snapshot: Snapshot,
  files: ReadonlyMap<string, Buffer>,
  selection?: ReadonlySet<string>,
) {
  const roots = new Set(
    snapshot.records.flatMap((row) =>
      row.kind === 'Sequence' && row.placement.kind === 'root' ? [row.ownerId] : [],
    ),
  );
  const targets = snapshot.records.filter((row) =>
    selection ? selection.has(row.id) : row.kind === 'Callable' && roots.has(row.id),
  );
  const catalog = [];
  for (const entry of targets) {
    const read = async (context: WorkflowAccessQuery['context']) => {
      const control = new StructureReadBudget({
        statements: 500,
        items: 60000,
        bytes: 10000000,
        timeoutMs: 10000,
        rows: 16000,
      });
      const query = { targetId: entry.id, snapshotId: snapshot.snapshotId, context };
      const response = await WorkflowAccess.read(
        new InMemoryStructureFacts(snapshot, control),
        query,
        control,
      );
      if (response.kind !== 'ready') throw Error(response.reason);
      assert.deepEqual(response.value, WorkflowAccess.project(snapshot, query));
      return response.value;
    };
    const global = await read({ kind: 'contextless' });
    const eligible: WorkflowAccessResult[] = [];
    for (const context of snapshot.contexts) {
      if (context.kind !== 'application-resolution') continue;
      const result = await read({ kind: 'selected', ids: [context.id] });
      if (
        [...result.reads, ...result.writes].some((access) =>
          access.steps.some((step) => step.binding?.contextIds.includes(context.id)),
        )
      )
        eligible.push(result);
    }
    // Never combine results from different receiver allocations in a single view.
    const result = eligible.length === 1 && eligible[0] ? eligible[0] : global;
    const entries = [...result.reads, ...result.writes];
    const ids = new Set<string>([result.rootId]);
    for (const access of entries) {
      ids.add(access.tableId);
      ids.add(access.statementId);
      for (const step of access.steps) ids.add(step.callId);
    }
    const sources = captureSources(
      snapshot,
      files,
      ids,
      (id, scene) => {
        for (const access of entries.filter((a) => a.statementId === id)) {
          const proof = access.contribution.witness;
          assert(proof.kind === 'qualified');
          assert(
            scene.edges.some(
              (e) =>
                e.kind === 'relation' &&
                e.family === 'effect' &&
                e.contributions.some(
                  (c) =>
                    c.modality === 'potential-effect' &&
                    c.targetId === access.tableId &&
                    c.witness.kind === 'qualified' &&
                    c.witness.recordId === proof.recordId,
                ),
            ),
          );
        }
      },
      result.context,
    );
    catalog.push({ result, sources });
  }
  assert(catalog.length && (!selection || selection.size === catalog.length));
  return catalog;
}
