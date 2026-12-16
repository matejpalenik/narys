import type { Context, RecordId, SnapshotId } from '@narys/semantic-model';
import type {
  BoundTest,
  LocalValueOrigin,
  SirLocalOrigins,
} from '@narys/semantic-model/domain/sir-local-origins';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { ContextSelection } from '../contract/generated/model';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations } from './projection-relations';
import { BranchTraces, type BranchPath, type ValueChanges } from './branch-traces';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureFactSet,
  type StructureReadResult,
} from './structural-projection-read';

export interface BranchNavigationQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly targetId: RecordId;
}

export function branchNavigationScope(
  { snapshotId, context, targetId }: BranchNavigationQuery,
  withOrigins: boolean,
) {
  return ProjectionKeys.key('scope', [
    withOrigins ? 'branch-navigation/local-origins/3' : 'branch-navigation/1',
    pins.policyDigest,
    snapshotId,
    context,
    targetId,
  ]);
}

/** A positive reading of a specific, witnessed test. Raw guard polarity stays intact. */
export type BranchPredicate = Omit<BoundTest, 'negated' | 'test'> & {
  readonly test: Exclude<BoundTest['test'], { kind: 'trim' }>;
  readonly reference: string;
  readonly guardId: RecordId<'GuardCondition'>;
  readonly positiveOn: 'true' | 'false';
};

// A prior string check must hold for the same binding on every route to
// this test. Never borrow a check from a sibling path or a later use.
function checkedString(
  paths: readonly BranchPath[],
  pointId: RecordId,
  reference: string,
  facts: readonly BranchPredicate[],
) {
  return paths.every(({ steps }) => {
    const index = steps.findIndex((s) => s.sourceId === pointId);
    if (index < 0) return true;
    const previous = steps.slice(0, index).findLast((s) => s.guardId);
    return (
      previous &&
      facts.some(
        (f) =>
          f.reference === reference &&
          f.test.kind === 'type' &&
          f.test.type === 'string' &&
          f.pointId === previous.sourceId &&
          f.guardId === previous.guardId &&
          f.positiveOn === previous.transitionKind,
      )
    );
  });
}

export interface BranchNavigationResult extends BranchNavigationQuery {
  readonly scopeId: string;
  readonly ownerId: RecordId<'Callable'>;
  readonly ownerName: string;
  readonly expression?: string;
  readonly predicates?: readonly BranchPredicate[];
  readonly references?: readonly (Omit<LocalValueOrigin, 'mutation' | 'tests'> & {
    readonly changes?: ValueChanges;
  })[];
  readonly entryTransitionIds: readonly RecordId<'ControlFlowTransition'>[];
  readonly paths: readonly BranchPath[];
  readonly gapIds: readonly string[];
  readonly limitations: readonly string[];
  readonly incomplete: boolean;
}

/** Trace potential continuations of one admitted choice within its callable. */
export class BranchNavigation {
  private constructor() {}

  public static project(
    snapshot: ReadableSirSnapshot,
    query: BranchNavigationQuery,
    origins?: SirLocalOrigins,
  ): BranchNavigationResult {
    if (snapshot.snapshotId !== query.snapshotId) throw new StructureReadError('unavailable');
    if (snapshot.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    return this.#derive(query, snapshot, snapshot.contexts, origins);
  }

  public static async read(
    reader: StructureFactsReader,
    query: BranchNavigationQuery,
    control: StructureReadControl,
    origins?: SirLocalOrigins,
  ): Promise<StructureReadResult<BranchNavigationResult>> {
    try {
      control.charge('items', 1);
      const { snapshotId, targetId, context } = query;
      if (reader.snapshot.snapshotId !== snapshotId)
        return { kind: 'failed', reason: 'unavailable' };
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4')
        return { kind: 'failed', reason: 'outside-pilot' };
      const contexts = context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      const policy = ProjectionContextPolicy.resolve(context, contexts);
      const scope = new StructureClosure(reader, control);
      const [target] = await scope.load([targetId]);
      if (
        (target?.kind !== 'Decision' && target?.kind !== 'MultiWaySelection') ||
        !policy.allows(target)
      )
        throw new StructureReadError('invalid-selection');
      const [owner] = await scope.load([target.ownerId]);
      if (owner?.kind !== 'Callable' || !policy.allows(owner))
        throw new StructureReadError('invalid-selection');
      await scope.executable(owner, 'body');
      if (origins) {
        const inputs = await scope.relations('out', [owner.id], ['CallableHasInput']);
        await scope.load(inputs.map((link) => link.targetId));
      }
      if (target.kind === 'Decision' && target.guardId) await scope.load([target.guardId]);
      const coverage = await reader.coverage([owner.id, targetId]);
      await scope.load(coverage.flatMap((c) => c.gapIds));
      await scope.load([...scope.records.values()].flatMap((r) => r.evidenceIds));
      const provenance = await reader.provenance({
        subjectIds: [...scope.records.keys()].sort(),
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length);
      const value = this.#derive(
        query,
        { ...scope.navigationInput(), coverage, provenance },
        contexts,
        origins,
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
    query: BranchNavigationQuery,
    input: StructureFactSet & Pick<ReadableSirSnapshot, 'sourceRevisionId'>,
    contexts: readonly Context[],
    origins?: SirLocalOrigins,
    control?: StructureReadControl,
  ): BranchNavigationResult {
    const { context, targetId } = query;
    const { facts } = ProjectionContextPolicy.resolve(context, contexts).knowledge(input);
    const knowledge = ProjectionRelations.knowledge(
      new Map(facts.records.map((r) => [r.id, r])),
      facts.provenance.facts,
      facts.provenance.associations,
    );
    const target = knowledge.records.get(targetId);
    if (target?.kind !== 'Decision' && target?.kind !== 'MultiWaySelection')
      throw new StructureReadError('invalid-selection');
    const owner = knowledge.records.get(target.ownerId);
    const graph = new BranchTraces(knowledge, target, control);
    if (owner?.kind !== 'Callable' || !graph.supported(owner) || !graph.supported(target))
      throw new StructureReadError('invalid-selection');
    const guard =
      target.kind === 'Decision' && target.guardId
        ? knowledge.records.get(target.guardId)
        : undefined;
    const expression =
      guard?.kind === 'GuardCondition' && graph.supported(guard)
        ? guard.guardExpression
        : undefined;
    const assessments = facts.coverage.filter(
      (c) => c.analysis === 'behavior' && (c.subjectId === owner.id || c.subjectId === targetId),
    );
    const gaps = [...new Set(assessments.flatMap((c) => c.gapIds))].sort().flatMap((id) => {
      const gap = knowledge.records.get(id);
      return gap?.kind === 'AnalysisGap' && graph.supported(gap) ? [gap] : [];
    });
    const { paths, entryTransitionIds, incomplete } = graph.trace();
    const bound = origins?.derive({
      owner,
      target,
      revisionId: input.sourceRevisionId,
      associations: facts.associations.filter((link) => {
        if (link.kind !== 'CallableHasInput' || link.sourceId !== owner.id) return false;
        const input = knowledge.records.get(link.targetId);
        return (
          input?.kind === 'OperationInput' &&
          knowledge
            .supports(link.id)
            .some((support) =>
              [...owner.evidenceIds, ...input.evidenceIds].every((id) =>
                support.evidenceIds.includes(id),
              ),
            )
        );
      }),
      records: knowledge.records,
      supported: (row) => graph.supported(row),
      charge: (bytes) => control?.charge('bytes', bytes),
    });
    const predicates: BranchPredicate[] = [];
    const guards = new Map<RecordId, RecordId<'GuardCondition'>>();
    if (bound?.length && entryTransitionIds.length) {
      for (const path of paths) {
        for (const step of path.steps) {
          if (step.guardId) guards.set(step.sourceId, step.guardId);
        }
      }
    }
    const references = bound?.map(({ mutation, tests, ...reference }) => {
      const changes = mutation && entryTransitionIds.length ? graph.changes(mutation) : undefined;
      for (const { negated, ...fact } of tests ?? []) {
        const guardId = guards.get(fact.pointId);
        const row = guardId && knowledge.records.get(guardId);
        if (
          !guardId ||
          row?.kind !== 'GuardCondition' ||
          row.guardExpression !== fact.expression ||
          !row.evidenceIds.includes(fact.evidenceId)
        )
          continue;
        const test = fact.test;
        if (
          test.kind === 'at-least' &&
          !bound.some((r) => r.name === test.limit && r.steps.length && !r.partial)
        )
          continue;
        // A zero initializer alone cannot rule out negatives, resets, or a
        // shadowed update. Every write must be a witnessed increment to this use.
        if (
          test.kind === 'positive-count' &&
          (reference.field ||
            reference.steps[0]?.kind !== 'declaration' ||
            !mutation?.writes.length ||
            mutation.reads.length !== 1 ||
            mutation.reads[0] !== fact.pointId ||
            changes?.readExpression !== fact.expression ||
            changes.writes.length !== mutation.writes.length ||
            !changes.writes.every(
              (w) => w.kind === 'increment' && w.toUse.at(-1)?.targetId === fact.pointId,
            ))
        )
          continue;
        if (test.kind === 'trim' && !checkedString(paths, fact.pointId, reference.name, predicates))
          continue;
        predicates.push({
          ...fact,
          test: test.kind === 'trim' ? { kind: 'blank' } : test,
          reference: reference.name,
          guardId,
          positiveOn: negated ? 'false' : 'true',
        });
      }
      return { ...reference, ...(changes && { changes }) };
    });
    if (origins)
      control?.charge(
        'items',
        predicates.length +
          (references?.reduce((n, r) => n + 1 + r.uses.length + r.steps.length, 0) ?? 0),
      );
    return {
      ...query,
      scopeId: branchNavigationScope(query, !!origins),
      ownerId: owner.id,
      ownerName: owner.descriptiveName ?? owner.kind,
      ...(expression && { expression }),
      ...(references && { references }),
      ...(predicates.length && { predicates }),
      entryTransitionIds,
      paths,
      gapIds: gaps.map((gap) => gap.id),
      limitations: gaps.map((gap) => gap.reason),
      incomplete:
        incomplete ||
        !assessments.some((c) => c.subjectId === owner.id && c.status === 'complete') ||
        assessments.some((c) => c.status !== 'complete' || c.gapIds.length > 0) ||
        (target.kind === 'Decision' && !!target.guardId && !expression),
    };
  }
}
