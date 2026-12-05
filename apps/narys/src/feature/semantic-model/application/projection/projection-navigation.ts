import type {
  Lens,
  NavigationAction,
  Perspective,
  RouteStep,
} from '../../../../../../../docs/design/projection/contract/generated/model';
import registry from '../../../../../../../docs/design/projection/mapping-registry.json';
import type {
  Association,
  SirRecord,
  Snapshot,
} from '../../../../../../../docs/sir/executable/generated/model';

/** The request does not select a scope supported by the admitted snapshot. */
export class ProjectionScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectionScopeError';
  }
}

export type ArchitectureLens = Extract<Lens, 'structure' | 'capabilities' | 'implementations'>;

/** Selects direct members and verifies navigation witnesses against the same immutable snapshot. */
export class ProjectionNavigation {
  private readonly outgoing = new Map<string, Association[]>();
  private readonly roots = new Map<string, string>();

  constructor(
    snapshot: Snapshot,
    private readonly records: ReadonlyMap<string, SirRecord>,
  ) {
    for (const association of snapshot.associations) {
      const current = this.outgoing.get(association.sourceId) ?? [];
      current.push(association);
      this.outgoing.set(association.sourceId, current);
    }
    for (const record of snapshot.records) {
      if (
        'placement' in record &&
        record.placement?.kind === 'root' &&
        record.ownerId !== undefined
      ) {
        if (this.roots.has(record.ownerId))
          throw new ProjectionScopeError('Callable has multiple executable roots');
        this.roots.set(record.ownerId, record.id);
      }
    }
  }

  /** Selects direct members using only associations admitted by the selected lens. */
  membership(
    root: string,
    lens: ArchitectureLens,
    perspective: Perspective,
  ): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, string[]>();
    for (const relation of this.outgoing.get(root) ?? []) {
      if (!this.matches(relation, lens, perspective)) continue;
      const member = this.records.get(relation.targetId);
      if (member === undefined) throw new ProjectionScopeError('Membership has an unknown target');
      const rule = registry.recordKinds[member.kind];
      if (rule.disposition !== 'component' || !rule.perspectives.some((p) => p === perspective))
        continue;
      const supports = result.get(member.id) ?? [];
      supports.push(relation.id);
      result.set(member.id, supports);
    }
    for (const supports of result.values()) supports.sort();
    return result;
  }

  /** Returns the actual reachable local views of a canonical record. */
  actions(id: string, perspective: Perspective): readonly NavigationAction[] {
    const record = this.records.get(id);
    const actions: NavigationAction[] = [];
    if (this.membership(id, 'structure', perspective).size > 0) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'structure',
        perspective,
        detail: 'overview',
      });
    }
    if (this.membership(id, 'capabilities', perspective).size > 0) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'capabilities',
        perspective,
        detail: 'overview',
      });
    }
    if (
      record?.kind === 'Operation' &&
      this.membership(id, 'implementations', perspective).size > 0
    ) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'implementations',
        perspective,
        detail: 'detailed',
      });
    }
    if (record?.kind === 'Callable' && this.roots.has(id)) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'body',
        perspective: 'behaviour',
        detail: 'detailed',
      });
    }
    return actions;
  }

  /** Returns the root placement of an established callable body. */
  body(callable: string): string {
    const root = this.roots.get(callable);
    if (root === undefined || this.records.get(callable)?.kind !== 'Callable')
      throw new ProjectionScopeError('The selected callable has no established body');
    return root;
  }

  /** Exposes declaration navigation only for witnessed call bindings in this snapshot. */
  referenceActions(origin: SirRecord): readonly NavigationAction[] {
    const groups = new Map<string, string[]>();
    for (const binding of this.callBindings(origin)) {
      const current = groups.get(binding.callableId) ?? [];
      current.push(binding.id);
      groups.set(binding.callableId, current);
    }
    return [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([targetId, supportIds]) => ({
        kind: 'follow-reference',
        targetId,
        lens: 'referenced-target',
        perspective: this.roots.has(targetId) ? 'behaviour' : 'implementation',
        detail: this.roots.has(targetId) ? 'detailed' : 'overview',
        supportIds: supportIds.sort(),
      }));
  }

  /** Rejects disconnected, unwitnessed and cyclic containment routes. */
  verifyRoute(route: readonly RouteStep[], anchor: string): void {
    const containment = new Set<string>();
    let previous: string | undefined;
    for (const step of route) {
      if (previous !== undefined && step.fromId !== previous)
        throw new ProjectionScopeError('Projection route is disconnected');
      const witnesses = this.witnesses(step);
      if (step.supportIds.length === 0 || step.supportIds.some((id) => !witnesses.includes(id)))
        throw new ProjectionScopeError('Projection route has no matching witness');
      if (step.kind === 'referenced-target' || step.kind === 'implementations') containment.clear();
      else {
        containment.add(step.fromId);
        if (containment.has(step.toId))
          throw new ProjectionScopeError('Projection route cycles through containment');
      }
      previous = step.toId;
    }
    if (previous !== undefined && previous !== anchor)
      throw new ProjectionScopeError('Projection route does not end at its anchor');
  }

  private witnesses(step: RouteStep): readonly string[] {
    const origin = this.records.get(step.fromId);
    const target = this.records.get(step.toId);
    if (origin === undefined || target === undefined) return [];
    switch (step.kind) {
      case 'body':
        return this.roots.get(origin.id) === target.id ? [target.id] : [];
      case 'behaviour':
        return 'placement' in target &&
          target.placement?.kind === 'child' &&
          target.placement.parentId === origin.id
          ? [target.id]
          : [];
      case 'summary':
        return origin.kind === 'BehaviorGroup' && origin.memberIds.some((id) => id === target.id)
          ? [origin.id]
          : [];
      case 'referenced-target': {
        const associations = (this.outgoing.get(origin.id) ?? []).flatMap((a) =>
          a.targetId === target.id && (a.kind === 'DependsOn' || a.kind === 'ImplementedBy')
            ? [a.id]
            : [],
        );
        const bindings = this.callBindings(origin)
          .filter((binding) => binding.callableId === target.id)
          .map(({ id }) => id);
        return [...associations, ...bindings];
      }
      case 'structure':
      case 'capabilities':
      case 'implementations': {
        const lens = step.kind;
        return (this.outgoing.get(origin.id) ?? []).flatMap((relation) =>
          relation.targetId === target.id && this.matches(relation, lens, 'implementation')
            ? [relation.id]
            : [],
        );
      }
    }
  }

  private callBindings(origin: SirRecord) {
    if (origin.kind !== 'CallSite') return [];
    return origin.applicableBindingIds.flatMap((id) => {
      const binding = this.records.get(id);
      return binding?.kind === 'TargetBinding' && binding.referenceId === origin.targetReferenceId
        ? [binding]
        : [];
    });
  }

  private matches(
    relation: Association,
    lens: ArchitectureLens,
    perspective: Perspective,
  ): boolean {
    switch (lens) {
      case 'capabilities':
        return relation.kind === 'ExposesOperation';
      case 'implementations':
        return relation.kind === 'ImplementedBy';
      case 'structure':
        if (relation.kind === 'Declares') return perspective === 'implementation';
        return registry.associations[relation.kind].disposition === 'containment';
    }
  }
}
