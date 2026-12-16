import type {
  RecordId,
  Record_CallSite,
  Record_ControlFlowTransition,
  SirRecord,
} from '@narys/semantic-model';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

export interface WorkflowGuard {
  readonly id: RecordId<'GuardCondition'>;
  readonly expression: string;
  readonly polarity: boolean;
}

interface Site {
  readonly call: Record_CallSite;
  readonly transitionIds: readonly RecordId<'ControlFlowTransition'>[];
  readonly guards: readonly WorkflowGuard[];
  readonly qualifierIds: readonly string[];
}

type Transition = Record_ControlFlowTransition;
type Owner = RecordId<'Callable'>;

/** Find one static control witness per reachable call. Nesting alone never establishes a path. */
export class WorkflowControl {
  readonly #knowledge: RelationshipKnowledge;
  readonly #entries = new Map<Owner, RecordId[]>();
  readonly #outgoing = new Map<RecordId, Transition[]>();
  readonly #cache = new Map<Owner, { sites: Site[]; incomplete: boolean }>();

  public constructor(knowledge: RelationshipKnowledge) {
    this.#knowledge = knowledge;
    for (const row of knowledge.records.values()) {
      if (row.kind === 'ControlPoint' && row.pointKind === 'entry') {
        const region = knowledge.records.get(row.regionId);
        if (
          region?.kind === 'Sequence' &&
          region.placement.kind === 'root' &&
          region.ownerId === row.ownerId &&
          this.#supported(region) &&
          this.#supported(row)
        ) {
          const entries = this.#entries.get(row.ownerId) ?? [];
          entries.push(row.id);
          this.#entries.set(row.ownerId, entries);
        }
      }
      if (row.kind === 'ControlFlowTransition') {
        const edges = this.#outgoing.get(row.sourceId) ?? [];
        edges.push(row);
        this.#outgoing.set(row.sourceId, edges);
      }
    }
  }

  public reachable(owner: Owner) {
    const cached = this.#cache.get(owner);
    if (cached) return cached;
    const entries = this.#entries.get(owner);
    const entry = entries?.[0];
    const result: { sites: Site[]; incomplete: boolean } = { sites: [], incomplete: false };
    this.#cache.set(owner, result);
    if (!entry || entries?.length !== 1) {
      result.incomplete = true;
      return result;
    }
    const queue = [entry];
    const previous = new Map<RecordId, Transition>();
    for (const id of queue) {
      const source = this.#knowledge.records.get(id);
      if (!source) continue;
      if (source.kind === 'CallSite') {
        const path = ProjectionRelations.callPath(source, this.#knowledge.records);
        const qualifiers = path && ProjectionRelations.qualifiers(path);
        if (
          !path ||
          !qualifiers ||
          path.some((r) => !this.#supported(r)) ||
          qualifiers.some((q) => !this.#knowledge.bases(q).length)
        ) {
          result.incomplete = true;
        } else {
          const steps: Transition[] = [];
          let edge = previous.get(id);
          while (edge) {
            steps.push(edge);
            edge = previous.get(edge.sourceId);
          }
          steps.reverse();
          result.sites.push({
            call: source,
            transitionIds: steps.map((e) => e.id),
            guards: steps.flatMap((e) => this.#guards(e)),
            qualifierIds: qualifiers,
          });
        }
      }
      const edges = this.#outgoing.get(id) ?? [];
      if (
        !edges.length &&
        !(
          source.kind === 'ControlPoint' &&
          (source.pointKind === 'exit' || source.pointKind === 'exception-exit')
        )
      )
        result.incomplete = true;
      for (const edge of edges.toSorted((a, b) => a.id.localeCompare(b.id))) {
        const target = this.#knowledge.records.get(edge.targetId);
        if (
          !target ||
          edge.ownerId !== owner ||
          !('ownerId' in target) ||
          target.ownerId !== owner ||
          !this.#supported(edge) ||
          !this.#supported(target) ||
          !this.#allows(source, edge)
        ) {
          result.incomplete = true;
          continue;
        }
        if (target.id === entry || previous.has(target.id)) continue;
        previous.set(target.id, edge);
        queue.push(target.id);
      }
    }
    return result;
  }

  #supported(row: SirRecord) {
    return row.evidenceIds.length > 0 && this.#knowledge.bases(row.id).length > 0;
  }

  #guards(edge: Transition): WorkflowGuard[] {
    if (!edge.guardId) return [];
    const guard = this.#knowledge.records.get(edge.guardId);
    if (guard?.kind !== 'GuardCondition' || !this.#supported(guard) || !guard.guardExpression)
      return [];
    return [
      { id: guard.id, expression: guard.guardExpression, polarity: edge.transitionKind === 'true' },
    ];
  }

  #allows(source: SirRecord, edge: Transition) {
    const kind = edge.transitionKind;
    // A resumed completion needs a matching pending transfer. Stop at that boundary.
    if (kind === 'finally-resume') return false;
    if (source.kind === 'Return') return kind === 'return' || kind === 'finally-enter';
    if (source.kind === 'Throw')
      return kind === 'throw' || kind === 'exception' || kind === 'finally-enter';
    if (source.kind === 'Break') return kind === 'break' || kind === 'finally-enter';
    if (source.kind === 'Continue') return kind === 'continue' || kind === 'finally-enter';
    if (kind === 'true' || kind === 'false') {
      const target = this.#knowledge.records.get(edge.targetId);
      if (target?.kind === 'ControlPoint' && target.pointKind === 'entry') {
        const branch = this.#knowledge.records.get(target.regionId);
        if (branch?.kind === 'BranchRegion' && branch.branchKind !== kind) return false;
      }
      return (
        source.kind === 'ControlPoint' &&
        source.pointKind === 'test' &&
        this.#guards(edge).length === 1
      );
    }
    return edge.guardId === undefined;
  }
}
