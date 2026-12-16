import { strict as assert } from 'node:assert';
import {
  BranchNavigation,
  ControlStructure,
  InlineBranches,
  SemanticNodeLabels,
} from '@narys/projection/engine';
import type { ArchitectureMapData, MapItem } from '@narys/ui/components/architecture-map';
import type { ContextSelection } from '@narys/projection/model';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import type { Snapshot } from '@narys/semantic-model';
import { SirLocalOrigins } from '@narys/semantic-model/domain/sir-local-origins';
import { TypeScriptLocalValues } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-values';
import { TypeScriptNodeSyntax } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-node-syntax';
import { captureSources } from './capture-sources.mts';

/** Capture all source-backed choices using the same read as a scoped investigation. */
export async function prepareBranches(
  snapshot: Snapshot,
  files: ReadonlyMap<string, Buffer>,
  context: ContextSelection = { kind: 'contextless' },
  map?: ArchitectureMapData,
) {
  const revision = snapshot.records.find((row) => row.id === snapshot.sourceRevisionId);
  assert(revision?.kind === 'SourceRevision');
  const primary = {
    repository: revision.repositoryIdentifier,
    revision: revision.revisionIdentifier,
  };
  const acquired = {
    primary,
    dependencies: [],
    source: { read: (_: unknown, path: string) => files.get(path) },
  };
  const origins = new SirLocalOrigins(acquired, new TypeScriptLocalValues());
  const results = [];
  const structures = [];
  const readBudget = () =>
    new StructureReadBudget({
      statements: 500,
      items: 60000,
      bytes: 10000000,
      timeoutMs: 10000,
      rows: 16000,
    });
  const selected = new Set<string>();
  const displayed = new Map<string, Set<string>>();
  function collect(items: readonly MapItem[], body?: Set<string>) {
    for (const item of items) {
      body?.add(item.node.primaryId);
      const owner = item.flow?.coverage.subjectId;
      const children = owner ? (displayed.get(owner) ?? new Set<string>()) : body;
      if (owner && children) displayed.set(owner, children);
      collect(item.children ?? [], children);
      collect(item.branch?.steps ?? [], children);
    }
  }
  if (map) collect(map.columns.flat());
  const outcomes = new Map<string, Set<string>>();
  for (const record of snapshot.records) {
    if (
      record.contextId &&
      (context.kind !== 'selected' || !context.ids.includes(record.contextId))
    )
      continue;
    if (record.kind === 'Sequence' && record.placement.kind === 'root') {
      const query = { targetId: record.ownerId, snapshotId: snapshot.snapshotId, context };
      const value = ControlStructure.project(snapshot, query);
      if (!value.controls.length && !displayed.has(value.targetId)) continue;
      const budget = readBudget();
      assert.deepEqual(
        await ControlStructure.read(new InMemoryStructureFacts(snapshot, budget), query, budget),
        { kind: 'ready', value },
      );
      structures.push(value);
      selected.add(value.targetId);
      for (const control of value.controls) selected.add(control.id);
      continue;
    }
    if (record.kind !== 'Decision' && record.kind !== 'MultiWaySelection') continue;
    const query = {
      targetId: record.id,
      snapshotId: snapshot.snapshotId,
      context,
    };
    const budget = readBudget();
    const result = BranchNavigation.project(snapshot, query, origins);
    assert.deepEqual(
      await BranchNavigation.read(
        new InMemoryStructureFacts(snapshot, budget),
        query,
        budget,
        origins,
      ),
      { kind: 'ready', value: result },
    );
    selected.add(record.id);
    selected.add(result.ownerId);
    for (const ref of result.references ?? []) {
      for (const step of ref.steps) selected.add(step.sourceId);
      for (const write of ref.changes?.writes ?? []) {
        selected.add(write.recordId);
        if (write.loopExit) selected.add(write.loopExit.recordId);
      }
    }
    const members = outcomes.get(result.ownerId) ?? new Set<string>();
    members.add(record.id);
    outcomes.set(result.ownerId, members);
    for (const path of result.paths) {
      const destination = path.steps.find((s) => s.targetId === path.destinationId);
      if (destination) members.add(destination.recordId);
      for (const step of [...path.steps, ...path.exceptions]) {
        if (step.recordKind !== 'Sequence') selected.add(step.recordId);
      }
    }
    results.push(result);
  }
  const labels = new SemanticNodeLabels(
    { snapshotId: snapshot.snapshotId, context },
    acquired,
    new TypeScriptNodeSyntax(),
    results,
  );
  return { selected, labels, structures, results, displayed, outcomes };
}

export async function captureBranches(
  snapshot: Snapshot,
  files: ReadonlyMap<string, Buffer>,
  context: ContextSelection = { kind: 'contextless' },
  map?: ArchitectureMapData,
) {
  const { selected, labels, structures, results, displayed, outcomes } = await prepareBranches(
    snapshot,
    files,
    context,
    map,
  );
  // Use the records already on the system map, or the choice and outcome
  // records of the callable itself when the repository has no such map.
  const sources = captureSources(snapshot, files, selected, undefined, context).map((row) => {
    const caption = labels.project(row.binding.target, row.response);
    return caption ? { ...row, caption } : row;
  });
  return {
    structures,
    results: results.map((result) => {
      const { ownerId, targetId } = result;
      const body = displayed.get(ownerId);
      const recordIds = body?.has(targetId) ? body : outcomes.get(ownerId)!;
      const routes = InlineBranches.project(result, {
        snapshotId: snapshot.snapshotId,
        context,
        targetId,
        ownerId,
        recordIds,
      });
      return { ...result, routes };
    }),
    sources,
  };
}
