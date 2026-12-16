import type {
  RecordId,
  Record_ControlFlowTransition as Transition,
  Record_ControlPoint,
  Record_Decision,
  Record_MultiWaySelection,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { LocalMutation, LocalWrite } from '@narys/semantic-model/domain/sir-local-origins';
import { SirControlFlow } from '@narys/semantic-model/domain/sir-control-flow';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import { StructureReadError, type StructureReadControl } from './structural-projection-read';

/** A control point keeps its own endpoint ID. Its region supplies the inspectable source. */
export interface BranchStep extends Pick<
  Transition,
  | 'id'
  | 'sourceId'
  | 'targetId'
  | 'transitionKind'
  | 'guardId'
  | 'caseExpression'
  | 'cleanup'
  | 'evidenceIds'
> {
  readonly guardExpression?: string;
  readonly pointKind?: Record_ControlPoint['pointKind'];
  readonly recordId: RecordId;
  readonly recordKind: SirRecord['kind'];
  readonly fallthrough?: true;
}

export interface BranchPath {
  /** One reached step after the last guard, if it has an inspectable destination. */
  readonly destinationId?: BranchStep['targetId'];
  readonly steps: readonly BranchStep[];
  readonly exceptions: readonly BranchStep[];
  readonly stop: 'choice' | 'loop' | 'exit' | 'exception-exit' | 'gap';
}

/** Each write has its own entry and successful continuation. Siblings can be alternatives. */
export interface ValueChange extends LocalWrite {
  readonly entryTransitionIds: readonly Transition['id'][];
  readonly toUse: readonly BranchStep[];
  readonly loopExit?: {
    readonly recordId: RecordId<'CollectionIteration'>;
    readonly evidenceId: RecordId<'SourceSpan'>;
    readonly expression: string;
    readonly repeats: boolean;
  };
}
export interface ValueChanges {
  readonly writes: readonly ValueChange[];
  readonly readExpression?: string;
  readonly unchanged?: readonly Transition['id'][];
  readonly continued?: readonly Transition['id'][];
}

type Choice = Record_Decision | Record_MultiWaySelection;
type Lane = readonly NonNullable<Transition['cleanup']>[];
type Cursor = { id: RecordId; pending: Lane };
type Walk = Cursor & { steps: BranchStep[]; exceptions: BranchStep[]; visited: Set<RecordId> };

function advance(edge: BranchStep, pending: Lane): Cursor {
  if (edge.transitionKind === 'finally-enter' && edge.cleanup)
    return { id: edge.targetId, pending: [...pending, edge.cleanup] };
  return {
    id: edge.targetId,
    pending: edge.transitionKind === 'finally-resume' ? pending.slice(0, -1) : pending,
  };
}
function exceptional(step: BranchStep, point: SirRecord | undefined) {
  return (
    step.transitionKind === 'exception' ||
    (step.transitionKind === 'finally-enter' &&
      step.cleanup?.completionKind === 'throw' &&
      point?.kind !== 'Throw')
  );
}

function ambiguousTest(steps: readonly BranchStep[]) {
  return (
    new Set(steps.map((s) => s.transitionKind)).size !== steps.length ||
    new Set(steps.map((s) => s.guardId)).size > 1
  );
}

function choice(point: Record_ControlPoint) {
  return point.pointKind === 'test' || point.pointKind === 'dispatch';
}

/** Follow admitted edges only. A lexical child can validate an endpoint, never create one. */
export class BranchTraces {
  readonly #knowledge: RelationshipKnowledge;
  readonly #target: Choice;
  readonly #control: StructureReadControl | undefined;
  readonly #outgoing = new Map<RecordId, Transition[]>();
  readonly #entries: RecordId[] = [];
  readonly #cases = new Set<RecordId>();
  #incomplete = false;
  #work = 0;

  public constructor(
    knowledge: RelationshipKnowledge,
    target: Choice,
    control?: StructureReadControl,
  ) {
    this.#knowledge = knowledge;
    this.#target = target;
    this.#control = control;
    for (const row of knowledge.records.values()) {
      if (!('ownerId' in row) || row.ownerId !== target.ownerId) continue;
      if (row.kind === 'ControlFlowTransition') {
        const edges = this.#outgoing.get(row.sourceId) ?? [];
        edges.push(row);
        this.#outgoing.set(row.sourceId, edges);
      }
      if (
        row.kind === 'BranchRegion' &&
        row.placement.kind === 'child' &&
        row.placement.parentId === target.id
      )
        this.#cases.add(row.id);
      if (row.kind === 'ControlPoint' && row.pointKind === 'entry') {
        const region = knowledge.records.get(row.regionId);
        if (
          region?.kind === 'Sequence' &&
          region.placement.kind === 'root' &&
          this.#validPoint(row)
        )
          this.#entries.push(row.id);
      }
    }
  }

  public supported(row: SirRecord) {
    return ProjectionRelations.supported(row, this.#knowledge);
  }

  #validPoint(row: SirRecord) {
    if (!('ownerId' in row) || row.ownerId !== this.#target.ownerId || !this.supported(row))
      return false;
    if (row.kind !== 'ControlPoint') return 'placement' in row;
    const region = this.#knowledge.records.get(row.regionId);
    return (
      !!region && 'ownerId' in region && region.ownerId === row.ownerId && this.supported(region)
    );
  }

  #step(from: SirRecord, edge: Transition): BranchStep | undefined {
    const { records } = this.#knowledge;
    const {
      id,
      sourceId,
      targetId,
      transitionKind: kind,
      caseExpression,
      cleanup,
      guardId,
      evidenceIds,
    } = edge;
    const to = records.get(targetId);
    if (!to || !this.#validPoint(to) || !this.supported(edge)) return;
    if (
      edge.identity.policy === 'synthetic-control' &&
      edge.identity.key !==
        CanonicalIdentity.tuple([
          edge.ownerId,
          sourceId,
          targetId,
          kind,
          ...(cleanup ? [cleanup.token] : []),
        ])
    )
      return;
    const record = to.kind === 'ControlPoint' ? records.get(to.regionId) : to;
    if (!record) return;
    const branch =
      to.kind === 'ControlPoint' && to.pointKind === 'entry' && record.kind === 'BranchRegion'
        ? record
        : undefined;
    const selected =
      from.kind === 'ControlPoint' &&
      branch?.placement.kind === 'child' &&
      branch.placement.parentId === from.regionId;
    if ((kind === 'finally-enter' || kind === 'finally-resume') !== !!cleanup) return;
    if (cleanup) {
      const boundary = records.get(cleanup.boundaryId);
      if (boundary?.kind !== 'ExceptionBoundary' || !this.#validPoint(boundary)) return;
    }
    const transfer =
      from.kind === 'Return' ||
      from.kind === 'Break' ||
      from.kind === 'Continue' ||
      from.kind === 'Throw'
        ? from.kind.toLowerCase()
        : undefined;
    if (transfer && (kind === 'finally-enter' ? cleanup?.completionKind : kind) !== transfer)
      return;
    if (
      kind === 'return' &&
      !(
        to.kind === 'ControlPoint' &&
        to.pointKind === 'exit' &&
        record.kind === 'Sequence' &&
        record.placement.kind === 'root'
      )
    )
      return;
    const conditional = kind === 'true' || kind === 'false';
    const guard = guardId && records.get(guardId);
    if (conditional) {
      if (
        from.kind !== 'ControlPoint' ||
        from.pointKind !== 'test' ||
        guard?.kind !== 'GuardCondition' ||
        !guard.guardExpression ||
        !this.supported(guard) ||
        !guard.evidenceIds.some((span) => from.evidenceIds.includes(span)) ||
        (selected && branch?.branchKind !== kind)
      )
        return;
    } else if (guardId || (from.kind === 'ControlPoint' && from.pointKind === 'test')) return;
    if (kind === 'case' && !caseExpression?.trim()) return;
    if (kind === 'case' || kind === 'default' || kind === 'case-unmatched') {
      if (
        from.kind !== 'ControlPoint' ||
        from.pointKind !== 'dispatch' ||
        records.get(from.regionId)?.kind !== 'MultiWaySelection'
      )
        return;
      if (
        kind === 'case-unmatched'
          ? selected
          : !selected || branch?.branchKind !== kind || branch.caseExpression !== caseExpression
      )
        return;
    } else if (
      from.kind === 'ControlPoint' &&
      from.pointKind === 'dispatch' &&
      records.get(from.regionId)?.kind === 'MultiWaySelection'
    )
      return;
    return {
      id,
      sourceId,
      targetId,
      transitionKind: kind,
      evidenceIds,
      recordId: record.id,
      recordKind: record.kind,
      ...(kind === 'normal' &&
        this.#target.kind === 'MultiWaySelection' &&
        branch &&
        this.#cases.has(branch.id) && { fallthrough: true }),
      ...(to.kind === 'ControlPoint' && { pointKind: to.pointKind }),
      ...(guard?.kind === 'GuardCondition' &&
        guard.guardExpression && { guardId: guard.id, guardExpression: guard.guardExpression }),
      ...(caseExpression !== undefined && { caseExpression }),
      ...(cleanup && { cleanup }),
    };
  }

  #next({ id, pending }: Cursor) {
    const source = this.#knowledge.records.get(id);
    const edges = this.#outgoing.get(id) ?? [];
    this.#charge(1 + edges.length);
    const steps: BranchStep[] = [];
    if (!source) return steps;
    for (const edge of edges) {
      if (edge.transitionKind === 'finally-resume') {
        const lane = pending.at(-1);
        if (
          !lane ||
          lane.token !== edge.cleanup?.token ||
          lane.boundaryId !== edge.cleanup.boundaryId ||
          lane.completionKind !== edge.cleanup.completionKind
        )
          continue;
      }
      const step = this.#step(source, edge);
      if (step) steps.push(step);
      else this.#incomplete = true;
    }
    return steps.sort((a, b) => a.id.localeCompare(b.id));
  }

  #charge(count: number) {
    this.#work += count;
    if (this.#work > 32768) throw new StructureReadError('reader-limit');
    this.#control?.charge('items', count);
  }

  // Select an action on the witnessed path. Nested operands stay in the trace. An
  // enclosing invocation or transfer is eligible only if execution also reaches it.
  #destination(steps: readonly BranchStep[]) {
    const suffix = steps.slice(
      Math.max(
        0,
        steps.findLastIndex((step) => step.guardId),
      ),
    );
    const reached = suffix.filter(
      (step) => step.recordKind !== 'Sequence' && step.recordId !== this.#target.id,
    );
    const [first, ...rest] = reached.filter(
      (step) => step.recordKind !== 'Evaluation' && step.recordKind !== 'BranchRegion',
    );
    if (first?.recordKind !== 'CallSite') return (first ?? reached[0])?.targetId;
    let action = first;
    for (const step of rest) {
      if (
        !['CallSite', 'Throw', 'Return'].includes(step.recordKind) ||
        !SirControlFlow.contains(this.#knowledge.records, step.recordId, action.recordId)
      )
        break;
      action = step;
    }
    return action.targetId;
  }

  // Enter the first test by an actual path from the callable entry. Later tests of an
  // && or || expression are continuations, not independent points of entry.
  #entry() {
    const [root] = this.#entries;
    if (!root || this.#entries.length !== 1) return;
    type Visit = Cursor & { previous?: Visit; edgeId?: Transition['id'] };
    const queue: Visit[] = [{ id: root, pending: [] }];
    const seen = new Set<string>();
    for (const cursor of queue) {
      const key = CanonicalIdentity.tuple([cursor.id, ...cursor.pending.map((c) => c.token)]);
      if (seen.has(key)) continue;
      seen.add(key);
      const point = this.#knowledge.records.get(cursor.id);
      if (point?.kind === 'ControlPoint' && point.regionId === this.#target.id && choice(point)) {
        const ids: Transition['id'][] = [];
        for (let v: Visit | undefined = cursor; v?.edgeId; v = v.previous) ids.push(v.edgeId);
        return { id: point.id, entryTransitionIds: ids.reverse() };
      }
      for (const edge of this.#next(cursor))
        queue.push({ ...advance(edge, cursor.pending), previous: cursor, edgeId: edge.id });
    }
    return undefined;
  }

  /** Propagate one contributing definition per state. A replacement kills the old
   * definition. An update also consumes the prior value. */
  public changes(binding: LocalMutation): ValueChanges | undefined {
    const [root] = this.#entries;
    if (!root || this.#entries.length !== 1) return;
    type Visit = Cursor & {
      previous?: Visit;
      via?: BranchStep;
      from?: Visit;
      continued?: boolean;
    };
    const assignments = new Map<RecordId, LocalWrite>(binding.writes.map((w) => [w.recordId, w]));
    const targets = new Set<RecordId>(binding.reads);
    const reached = new Map<RecordId, ValueChange>();
    let unchanged: Transition['id'][] | undefined;
    let continued: Transition['id'][] | undefined;
    const queue: Visit[] = [{ id: root, pending: [] }];
    const visited = new Set<string>();
    const segment = (end: Visit, start?: Visit) => {
      const steps: BranchStep[] = [];
      for (let v: Visit | undefined = end; v && v !== start && v.via; v = v.previous)
        steps.push(v.via);
      this.#charge(steps.length);
      return steps.reverse();
    };
    for (const cursor of queue) {
      const { id, pending, from } = cursor;
      const key = CanonicalIdentity.tuple([
        id,
        from?.id ?? '',
        cursor.continued ? 'continue' : '',
        ...pending.map((c) => c.token),
      ]);
      if (visited.has(key)) continue;
      visited.add(key);
      const current = from && assignments.get(from.id);
      if (targets.has(id) && from) {
        if (current && !reached.has(current.recordId)) {
          const entry = segment(from);
          const toUse = segment(cursor, from);
          const exit = toUse.find((s) => s.transitionKind === 'iteration-exhausted');
          const point = exit && this.#knowledge.records.get(exit.sourceId);
          const loop =
            point?.kind === 'ControlPoint' && point.pointKind === 'dispatch'
              ? this.#knowledge.records.get(point.regionId)
              : undefined;
          reached.set(current.recordId, {
            ...current,
            entryTransitionIds: entry.map((s) => s.id),
            toUse,
            ...(exit &&
              loop?.kind === 'CollectionIteration' &&
              loop.evidenceIds[0] && {
                loopExit: {
                  recordId: loop.id,
                  evidenceId: loop.evidenceIds[0],
                  expression: loop.iterationSource,
                  repeats: entry.some(
                    (e) => e.sourceId === exit.sourceId && e.transitionKind === 'iteration-next',
                  ),
                },
              }),
          });
        } else if (!current && cursor.continued && !continued) {
          continued = segment(cursor).map((s) => s.id);
        } else if (!current && !unchanged) {
          unchanged = segment(cursor).map((s) => s.id);
        }
      }
      const source = this.#knowledge.records.get(id);
      const edges = this.#next(cursor);
      const normal = edges.filter((e) => !exceptional(e, source));
      if (
        source?.kind === 'ControlPoint' &&
        source.pointKind === 'dispatch' &&
        this.#knowledge.records.get(source.regionId)?.kind === 'CollectionIteration'
      ) {
        if (
          normal.some(
            (e) =>
              e.transitionKind !== 'iteration-next' && e.transitionKind !== 'iteration-exhausted',
          )
        )
          continue;
        if (new Set(normal.map((e) => e.transitionKind)).size !== normal.length) continue;
      } else if (source?.kind === 'ControlPoint' && source.pointKind === 'test') {
        if (ambiguousTest(normal)) continue;
      } else if (!(source?.kind === 'ControlPoint' && choice(source)) && normal.length > 1)
        continue;
      for (const edge of edges) {
        const next = { ...advance(edge, pending), previous: cursor, via: edge };
        if (
          (binding.parameter && id === root) ||
          (id === binding.declarationId && edge.transitionKind === 'normal')
        ) {
          queue.push({ ...next, from: cursor });
          continue;
        }
        // A throwing update has not changed the binding on the exception path.
        const write = assignments.get(id);
        if (write && from && edge.transitionKind === 'normal') {
          queue.push({ ...next, from: cursor });
          if (write.kind === 'assignment' || !current || current === write) continue;
        }
        queue.push({
          ...next,
          ...(from && { from }),
          continued: !current && (cursor.continued || edge.transitionKind === 'continue'),
        });
      }
    }
    if (!reached.size && !unchanged && !continued) return;
    return {
      writes: binding.writes.flatMap((w) => reached.get(w.recordId) ?? []),
      ...(binding.readExpression && { readExpression: binding.readExpression }),
      ...(unchanged && { unchanged }),
      ...(continued && { continued }),
    };
  }

  public trace() {
    const entry = this.#entry();
    const paths: BranchPath[] = [];
    if (!entry) return { entryTransitionIds: [], paths, incomplete: true };
    // A decision within a finally block cannot by itself establish the inbound completion.
    const queue: Walk[] = [
      { id: entry.id, pending: [], steps: [], exceptions: [], visited: new Set() },
    ];
    // Depth first keeps an earlier case ahead of later cases even when it takes
    // more steps to finish. The ordering never supplies a control transition.
    while (queue.length) {
      const cursor = queue.pop();
      if (!cursor) break;
      const { id, steps, exceptions, pending, visited } = cursor;
      const point = this.#knowledge.records.get(id);
      const region =
        point?.kind === 'ControlPoint' ? this.#knowledge.records.get(point.regionId) : undefined;
      const stop = (reason: BranchPath['stop']) => {
        if (reason === 'gap') this.#incomplete = true;
        if (steps.length) {
          const destinationId = this.#destination(steps);
          paths.push({ steps, exceptions, stop: reason, ...(destinationId && { destinationId }) });
        }
      };
      if (point?.kind === 'ControlPoint') {
        if (
          region?.kind === 'Sequence' &&
          region.placement.kind === 'root' &&
          (point.pointKind === 'exit' || point.pointKind === 'exception-exit')
        ) {
          stop(point.pointKind);
          continue;
        }
        if (choice(point) && point.regionId !== this.#target.id) {
          stop(
            region?.kind === 'Decision' || region?.kind === 'MultiWaySelection' ? 'choice' : 'loop',
          );
          continue;
        }
      }
      if (visited.has(id)) {
        stop('loop');
        continue;
      }
      visited.add(id);
      const split = point?.kind === 'ControlPoint' && choice(point);
      const next = this.#next(cursor);
      const onward = next.filter((edge) => {
        if (exceptional(edge, point)) {
          exceptions.push(edge);
          return false;
        }
        return true;
      });
      if (split && point.pointKind === 'test') {
        if (
          !['true', 'false'].every(
            (kind) => onward.filter((s) => s.transitionKind === kind).length === 1,
          )
        )
          this.#incomplete = true;
        if (ambiguousTest(onward)) {
          stop('gap');
          continue;
        }
        onward.sort((a, b) => b.transitionKind.localeCompare(a.transitionKind));
      } else if (split) {
        const destinations = new Set(onward.map((s) => s.recordId));
        if (
          [...this.#cases].some((caseId) => !destinations.has(caseId)) ||
          onward.filter((s) => s.transitionKind !== 'case').length !== 1
        )
          this.#incomplete = true;
        onward.sort((a, b) => this.#order(a) - this.#order(b));
      }
      if (!onward.length || (!split && onward.length > 1)) {
        stop('gap');
        continue;
      }
      if (onward.length === 1 && onward[0]) {
        steps.push(onward[0]);
        queue.push({ ...advance(onward[0], pending), steps, exceptions, visited });
        continue;
      }
      for (const edge of onward.reverse()) {
        this.#charge(steps.length + exceptions.length + 1);
        queue.push({
          ...advance(edge, pending),
          steps: [...steps, edge],
          exceptions: [...exceptions],
          visited: new Set(visited),
        });
      }
    }
    return {
      entryTransitionIds: entry.entryTransitionIds,
      paths,
      incomplete: this.#incomplete || !paths.length,
    };
  }

  #order(step: BranchStep) {
    const record = this.#knowledge.records.get(step.recordId);
    return record?.kind === 'BranchRegion' && record.placement.kind === 'child'
      ? record.placement.sourceOrder
      : Number.MAX_SAFE_INTEGER;
  }
}
