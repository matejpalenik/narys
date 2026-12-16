import type { Context, RecordId, SirRecord, SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { ContextSelection } from '../contract/generated/model';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations } from './projection-relations';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureFactSet,
  type StructureReadResult,
} from './structural-projection-read';

export interface ControlStructureQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly targetId: RecordId;
}

export type ControlCounts = {
  readonly decisions: number;
  readonly loops: number;
  readonly switches: number;
};

type Construct = Extract<
  SirRecord,
  { kind: 'Decision' | 'Loop' | 'CollectionIteration' | 'MultiWaySelection' }
>;
function isControl(row: SirRecord): row is Construct {
  return (
    row.kind === 'Decision' ||
    row.kind === 'MultiWaySelection' ||
    row.kind === 'Loop' ||
    row.kind === 'CollectionIteration'
  );
}
type Control = Pick<Construct, 'id' | 'kind' | 'evidenceIds'> & {
  readonly placement: readonly RecordId[];
  readonly ancestors: readonly RecordId[];
  readonly counts: ControlCounts;
  readonly cases?: readonly RecordId<'BranchRegion'>[];
  readonly defaultId?: RecordId<'BranchRegion'>;
};
type Call = {
  readonly id: RecordId<'CallSite'>;
  readonly placement: readonly RecordId[];
  readonly targetId: RecordId<'Callable'>;
  readonly evidenceIds: readonly RecordId<'SourceSpan'>[];
  readonly bindingIds: readonly string[];
};
export interface ControlStructureResult extends ControlStructureQuery {
  readonly scopeId: string;
  readonly name: string;
  readonly counts: ControlCounts;
  readonly controls: readonly Control[];
  readonly operations: readonly {
    readonly id: RecordId<'Operation'>;
    readonly supportId: string;
  }[];
  readonly calls: readonly Call[];
  readonly incomplete: boolean;
  readonly gapIds: readonly string[];
}

function empty() {
  return { decisions: 0, loops: 0, switches: 0 };
}

/** Static membership within one callable. Calls carry separate implementation witnesses. */
export class ControlStructure {
  private constructor() {}

  public static project(
    snapshot: ReadableSirSnapshot,
    query: ControlStructureQuery,
  ): ControlStructureResult {
    if (snapshot.snapshotId !== query.snapshotId) throw new StructureReadError('unavailable');
    if (snapshot.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    return this.#derive(query, snapshot, snapshot.contexts);
  }

  public static async read(
    reader: StructureFactsReader,
    query: ControlStructureQuery,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ControlStructureResult>> {
    try {
      control.charge('items', 1);
      const { targetId, context, snapshotId } = query;
      if (reader.snapshot.snapshotId !== snapshotId) throw new StructureReadError('unavailable');
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4')
        throw new StructureReadError('outside-pilot');
      const contexts = context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      const policy = ProjectionContextPolicy.resolve(context, contexts);
      const scope = new StructureClosure(reader, control);
      const [owner] = await scope.load([targetId]);
      if (owner?.kind !== 'Callable' || !policy.allows(owner))
        throw new StructureReadError('invalid-selection');
      await scope.executable(owner, 'body');
      const implementations = await scope.relations('in', [owner.id], ['ImplementedBy']);
      await scope.load(implementations.map((a) => a.sourceId));
      const coverage = await reader.coverage([owner.id]);
      await scope.load(coverage.flatMap((c) => c.gapIds));
      await scope.load([...scope.records.values()].flatMap((r) => r.evidenceIds));
      const provenance = await reader.provenance({
        subjectIds: [...scope.records.keys()].sort(),
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const value = this.#derive(
        query,
        { ...scope.navigationInput(), coverage, provenance },
        contexts,
        control,
      );
      return { kind: 'ready', value };
    } catch (error) {
      if (error instanceof StructureReadError || error instanceof ProjectionContextError)
        return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  static #derive(
    query: ControlStructureQuery,
    input: StructureFactSet,
    contexts: readonly Context[],
    budget?: StructureReadControl,
  ): ControlStructureResult {
    const { snapshotId, context, targetId } = query;
    const { facts } = ProjectionContextPolicy.resolve(context, contexts).knowledge(input);
    const knowledge = ProjectionRelations.knowledge(
      new Map(facts.records.map((r) => [r.id, r])),
      facts.provenance.facts,
      facts.provenance.associations,
    );
    const { records, bases } = knowledge;
    const supported = (row: SirRecord) => ProjectionRelations.supported(row, knowledge);
    const owner = records.get(targetId);
    if (owner?.kind !== 'Callable' || !supported(owner))
      throw new StructureReadError('invalid-selection');
    const members = facts.records.filter(
      (r) => 'ownerId' in r && r.ownerId === owner.id && 'placement' in r && r.placement,
    );
    const roots = members.filter((r) => r.kind === 'Sequence' && r.placement.kind === 'root');
    if (roots.length !== 1 || !roots[0] || !supported(roots[0]))
      throw new StructureReadError('invalid-selection');
    const root = roots[0];
    const children = new Map<string, SirRecord[]>();
    for (const row of members) {
      if (!('placement' in row) || row.placement?.kind !== 'child') continue;
      const id = row.placement.parentId;
      const group = children.get(id) ?? [];
      group.push(row);
      children.set(id, group);
    }
    const assessments = facts.coverage.filter(
      (c) => c.subjectId === owner.id && c.analysis === 'behavior',
    );
    const gapIds = [...new Set(assessments.flatMap((c) => c.gapIds))].sort();
    let incomplete =
      assessments.length === 0 ||
      assessments.some((c) => c.status !== 'complete') ||
      gapIds.length > 0;
    const counts = empty();
    const nested = new Map<string, ReturnType<typeof empty>>();
    const controls: Control[] = [];
    const calls: Call[] = [];
    // A disconnected occurrence is not an alternate root. Retain independently proved siblings.
    for (const row of members) {
      if (!isControl(row) && row.kind !== 'CallSite') continue;
      const path = ProjectionRelations.placementPath(row, records);
      budget?.charge('items', (path?.length ?? 0) + 1);
      if (!path || path.at(-1) !== root || !supported(row) || !path.every(supported)) {
        incomplete = true;
        continue;
      }
      const placement = [...path.map((r) => r.id).reverse(), row.id];
      if (row.kind === 'CallSite') {
        for (const link of ProjectionRelations.invocations(row, knowledge, () => 'outgoing')) {
          if (link.witness.kind !== 'binding' || link.witness.level !== 'implementation') continue;
          const target = records.get(link.targetId);
          const written = records.get(row.targetReferenceId);
          const bindingIds = link.witness.bindingIds.filter((id) => {
            const binding = records.get(id);
            return binding && supported(binding);
          });
          if (
            !bindingIds.length ||
            !written ||
            !supported(written) ||
            target?.kind !== 'Callable' ||
            !supported(target)
          )
            continue;
          calls.push({
            id: row.id,
            placement,
            targetId: target.id,
            bindingIds,
            evidenceIds: row.evidenceIds,
          });
        }
        continue;
      }
      const ancestors = path
        .filter(isControl)
        .map((r) => r.id)
        .reverse();
      const bucket =
        row.kind === 'Decision'
          ? 'decisions'
          : row.kind === 'MultiWaySelection'
            ? 'switches'
            : 'loops';
      counts[bucket]++;
      for (const id of ancestors) {
        const group = nested.get(id) ?? empty();
        group[bucket]++;
        nested.set(id, group);
      }
      const parts = children.get(row.id) ?? [];
      const cases: RecordId<'BranchRegion'>[] = [];
      let defaultId: RecordId<'BranchRegion'> | undefined;
      if (row.kind === 'MultiWaySelection')
        for (const part of parts) {
          if (part.kind !== 'BranchRegion') continue;
          if (!supported(part)) {
            incomplete = true;
            continue;
          }
          if (part.branchKind === 'case') cases.push(part.id);
          if (part.branchKind === 'default') defaultId = part.id;
        }
      controls.push({
        id: row.id,
        kind: row.kind,
        evidenceIds: row.evidenceIds,
        placement,
        ancestors,
        counts: empty(),
        ...(row.kind === 'MultiWaySelection' && {
          cases: cases.sort(),
          ...(defaultId && { defaultId }),
        }),
      });
    }
    const operations = facts.associations.flatMap((link) => {
      if (link.kind !== 'ImplementedBy' || link.targetId !== owner.id || !bases(link.id).length)
        return [];
      const operation = records.get(link.sourceId);
      return operation?.kind === 'Operation' && supported(operation)
        ? [{ id: operation.id, supportId: link.id }]
        : [];
    });
    return {
      ...query,
      scopeId: ProjectionKeys.key('scope', [
        'control-structure/1',
        pins.policyDigest,
        snapshotId,
        context,
        targetId,
      ]),
      name: owner.callableName ?? owner.descriptiveName ?? owner.kind,
      counts,
      controls: controls
        .map((c) => ({ ...c, counts: nested.get(c.id) ?? c.counts }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      calls: calls.sort((a, b) => a.id.localeCompare(b.id) || a.targetId.localeCompare(b.targetId)),
      operations: operations.sort((a, b) => a.id.localeCompare(b.id)),
      incomplete,
      gapIds,
    };
  }
}
