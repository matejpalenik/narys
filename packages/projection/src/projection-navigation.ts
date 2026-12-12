import type {
  Lens,
  MemberEntry,
  NavigationAction,
  Perspective,
  RouteStep,
} from '../contract/generated/model';
import registry from '../mapping-registry.json';
import type {
  Association,
  Association_StructuralPart,
  Record_TargetBinding,
  SirRecord,
} from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';

/** The request does not select a scope supported by the admitted snapshot. */
export class ProjectionScopeError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ProjectionScopeError';
  }
}

export type ArchitectureLens = Extract<Lens, 'structure' | 'capabilities' | 'implementations'>;

/** Selects direct members and verifies navigation witnesses against the same immutable snapshot. */
export class ProjectionNavigation {
  /** Association kinds that the draft.2 architecture view can display directly. */
  public static readonly directRelationshipKinds = [
    AssociationKinds.DependsOn,
    AssociationKinds.ExposesOperation,
    AssociationKinds.ImplementedBy,
  ] as const;

  readonly #outgoing: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #composition: Map<string, Association_StructuralPart> = new Map<
    string,
    Extract<Association, { kind: typeof AssociationKinds.StructuralPart }>
  >();
  readonly #implementations: Extract<
    Association,
    { kind: typeof AssociationKinds.ImplementedBy }
  >[] = [];
  readonly #exposedOperations: Set<string> = new Set<string>();
  readonly #mediatedResources: Set<string> = new Set<string>();
  readonly #groups: Map<string, string[]> = new Map<string, string[]>();
  readonly #roots: Map<string, string> = new Map<string, string>();
  readonly #snapshot: Pick<ReadableSirSnapshot, 'records' | 'associations' | 'sourceRevisionId'>;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #resolvedContext: boolean;
  readonly #hasWorkflowIndex: boolean;

  public constructor(
    snapshot: Pick<ReadableSirSnapshot, 'records' | 'associations' | 'sourceRevisionId'>,
    records: ReadonlyMap<string, SirRecord>,
    resolvedContext = false,
    hasWorkflowIndex = false,
  ) {
    this.#snapshot = snapshot;
    this.#records = records;
    this.#resolvedContext = resolvedContext;
    this.#hasWorkflowIndex = hasWorkflowIndex;

    for (const association of snapshot.associations) {
      const current = this.#outgoing.get(association.sourceId) ?? [];
      current.push(association);
      this.#outgoing.set(association.sourceId, current);
      if (association.kind === AssociationKinds.StructuralPart)
        this.#composition.set(association.targetId, association);
      if (association.kind === AssociationKinds.ImplementedBy)
        this.#implementations.push(association);
      if (association.kind === AssociationKinds.ExposesOperation)
        this.#exposedOperations.add(association.targetId);
    }
    for (const record of snapshot.records) {
      if (record.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff) {
        for (const id of record.extensions?.[
          ExtensionFields.BackgroundWorkAndEvents.HandoffMediator
        ] ?? [])
          this.#mediatedResources.add(id);
      }
      if (record.kind === RecordKinds.BehaviorGroup) {
        const groups = this.#groups.get(record.regionId) ?? [];
        groups.push(record.id);
        this.#groups.set(record.regionId, groups);
      }
      if (
        'placement' in record &&
        record.placement?.kind === 'root' &&
        record.ownerId !== undefined
      ) {
        if (this.#roots.has(record.ownerId))
          throw new ProjectionScopeError('Callable has multiple executable roots');
        this.#roots.set(record.ownerId, record.id);
      }
    }
  }

  /** Returns the same candidate kinds used by membership, for indexed readers. */
  public static membershipKinds(
    lens: ArchitectureLens,
    perspective: Perspective,
  ): readonly Association['kind'][] {
    return Object.keys(registry.associations)
      .filter((kind): kind is Association['kind'] => Object.hasOwn(registry.associations, kind))
      .filter((kind) => ProjectionNavigation.#matches(kind, lens, perspective));
  }

  /** Checks the registry for records that can anchor a structural scene. */
  public static supportsStructuralAnchor(record: SirRecord, perspective: Perspective): boolean {
    return (
      registry.recordKinds[record.kind].disposition === 'component' ||
      (record.kind === RecordKinds.SqlDatabase.SqlStatementDefinition && perspective === 'data')
    );
  }

  /** Labels a canonical subject using its admitted name or registered kind. */
  public static label(record: SirRecord): Pick<MemberEntry, 'label' | 'labelBasis'> {
    return record.descriptiveName
      ? { label: record.descriptiveName, labelBasis: 'descriptive-name' }
      : { label: record.kind, labelBasis: 'registered-kind' };
  }

  /** Checks whether a canonical association supplies a direct architectural relationship. */
  public static isDirectRelationship(
    kind: Association['kind'],
  ): kind is (typeof ProjectionNavigation.directRelationshipKinds)[number] {
    return this.directRelationshipKinds.some((allowed) => allowed === kind);
  }

  /** Selects direct members using only associations admitted by the selected lens. */
  public membership(
    root: string,
    lens: ArchitectureLens,
    perspective: Perspective,
  ): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, string[]>();
    for (const relation of this.#outgoing.get(root) ?? []) {
      if (!ProjectionNavigation.#matches(relation.kind, lens, perspective)) continue;
      const member = this.#records.get(relation.targetId);
      if (member === undefined) throw new ProjectionScopeError('Membership has an unknown target');
      const rule = registry.recordKinds[member.kind];
      if (rule.disposition !== 'component' || !rule.perspectives.some((p) => p === perspective))
        continue;
      const supports = result.get(member.id) ?? [];
      supports.push(relation.id);
      result.set(member.id, supports);
    }
    const record = this.#records.get(root);
    if (
      !this.#resolvedContext &&
      lens === 'structure' &&
      record?.kind === RecordKinds.System &&
      record.semanticDescription !== undefined
    ) {
      for (const member of this.#records.values()) {
        if (
          (member.kind === RecordKinds.Component ||
            member.kind === RecordKinds.Application ||
            member.kind === RecordKinds.DataResource ||
            this.#mediatedResources.has(member.id)) &&
          !this.#composition.has(member.id) &&
          !result.has(member.id) &&
          registry.recordKinds[member.kind].perspectives.some(
            (allowed) => allowed === perspective,
          ) &&
          this.#primaryEvidence(member)
        )
          result.set(member.id, [member.id]);
      }
    }
    if (
      !this.#resolvedContext &&
      lens === 'capabilities' &&
      record?.kind === RecordKinds.Component
    ) {
      for (const implementation of this.#implementations) {
        if (!this.#exposedOperations.has(implementation.sourceId)) continue;
        const path = this.#compositionPath(root, implementation.targetId);
        if (path.length === 0) continue;
        const supports = result.get(implementation.sourceId) ?? [];
        result.set(implementation.sourceId, [
          ...new Set([...supports, ...path, implementation.id]),
        ]);
      }
    }
    for (const supports of result.values()) supports.sort();
    return result;
  }

  /** Exposes bound references and summaries from a selected executable record. */
  public executionActions(origin: SirRecord): readonly NavigationAction[] {
    return [
      ...this.referenceActions(origin),
      ...(this.#groups.get(origin.id) ?? []).map((anchorId): NavigationAction => ({
        kind: 'open-focus',
        anchorId,
        lens: 'summary',
        perspective: 'behaviour',
        detail: 'overview',
      })),
    ];
  }

  /** Selects a system's workflows or one definition's distinct, canonical participations. */
  public workflowMembers(root: string): readonly SirRecord[] {
    const kind = this.#records.get(root)?.kind;
    if (kind === RecordKinds.System)
      return [...this.#records.values()].filter(
        (record) => record.kind === RecordKinds.WorkflowDefinition && this.#primaryEvidence(record),
      );
    if (kind === RecordKinds.WorkflowDefinition)
      return [...this.#records.values()].filter(
        (record) => record.kind === RecordKinds.WorkflowStep && record.workflowId === root,
      );
    return [];
  }

  /** Returns the actual reachable local views of a canonical record. */
  public actions(id: string, perspective: Perspective): readonly NavigationAction[] {
    const record = this.#records.get(id);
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
      record?.kind === RecordKinds.Operation &&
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
    if (record?.kind === RecordKinds.Callable && this.#roots.has(id)) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'body',
        perspective: 'behaviour',
        detail: 'detailed',
      });
    }
    if (
      record?.kind === RecordKinds.System &&
      (this.#hasWorkflowIndex || this.workflowMembers(id).length > 0)
    ) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'workflow',
        perspective: 'workflow',
        detail: 'overview',
      });
    }
    if (record?.kind === RecordKinds.WorkflowDefinition) {
      actions.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'workflow',
        perspective: 'workflow',
        detail: 'overview',
      });
    }
    if (record?.kind === RecordKinds.WorkflowStep) actions.push(...this.referenceActions(record));
    return actions;
  }

  /** Returns the root placement of an established callable body. */
  public body(callable: string): string {
    const root = this.#roots.get(callable);
    if (root === undefined || this.#records.get(callable)?.kind !== RecordKinds.Callable)
      throw new ProjectionScopeError('The selected callable has no established body');
    return root;
  }

  /** Exposes declaration navigation only for witnessed call bindings in this snapshot. */
  public referenceActions(origin: SirRecord): readonly NavigationAction[] {
    if (origin.kind === RecordKinds.WorkflowStep) {
      const participant = this.#records.get(origin.participantId);
      if (participant === undefined)
        throw new ProjectionScopeError('Workflow participation has an unknown target');
      const executable =
        this.#roots.has(participant.id) ||
        'placement' in participant ||
        participant.kind === RecordKinds.BehaviorGroup;
      return [
        {
          kind: 'follow-reference',
          targetId: participant.id,
          lens: 'referenced-target',
          perspective: executable ? 'behaviour' : 'implementation',
          detail: executable ? 'detailed' : 'overview',
          supportIds: [origin.id],
        },
      ];
    }
    const groups = new Map<string, string[]>();
    for (const binding of this.#callBindings(origin)) {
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
        perspective: this.#roots.has(targetId) ? 'behaviour' : 'implementation',
        detail: this.#roots.has(targetId) ? 'detailed' : 'overview',
        supportIds: supportIds.sort(),
      }));
  }

  /** Rejects disconnected, unwitnessed and cyclic containment routes. */
  public verifyRoute(route: readonly RouteStep[], anchor: string): void {
    const containment = new Set<string>();
    let previous: string | undefined;
    for (const step of route) {
      if (previous !== undefined && step.fromId !== previous)
        throw new ProjectionScopeError('Projection route is disconnected');
      const witnesses = this.#witnesses(step);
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

  /** Supplies the exact canonical step that a projected action can carry to the next scope. */
  public step(kind: RouteStep['kind'], fromId: string, toId: string): RouteStep | undefined {
    const step = { kind, fromId, toId, supportIds: [] };
    const supportIds = this.#witnesses(step).toSorted();
    return supportIds.length === 0 ? undefined : { ...step, supportIds };
  }

  #witnesses(step: RouteStep): readonly string[] {
    const origin = this.#records.get(step.fromId);
    const target = this.#records.get(step.toId);
    if (origin === undefined || target === undefined) return [];
    switch (step.kind) {
      case 'body':
        return this.#roots.get(origin.id) === target.id ? [target.id] : [];
      case 'behaviour':
        return 'placement' in target &&
          target.placement?.kind === 'child' &&
          target.placement.parentId === origin.id
          ? [target.id]
          : [];
      case 'summary':
        return origin.kind === RecordKinds.BehaviorGroup &&
          origin.memberIds.some((id) => id === target.id)
          ? [origin.id]
          : [];
      case 'referenced-target': {
        if (origin.kind === RecordKinds.WorkflowStep)
          return origin.participantId === target.id ? [origin.id] : [];
        const associations = (this.#outgoing.get(origin.id) ?? []).flatMap((a) =>
          a.targetId === target.id &&
          (a.kind === AssociationKinds.DependsOn || a.kind === AssociationKinds.ImplementedBy)
            ? [a.id]
            : [],
        );
        const bindings = this.#callBindings(origin)
          .filter((binding) => binding.callableId === target.id)
          .map(({ id }) => id);
        return [...associations, ...bindings];
      }
      case 'structure':
      case 'capabilities':
      case 'implementations': {
        return this.membership(origin.id, step.kind, 'implementation').get(target.id) ?? [];
      }
      case 'workflow':
        return this.workflowMembers(origin.id).some(({ id }) => id === target.id)
          ? [target.id]
          : [];
    }
  }

  #callBindings(origin: SirRecord): Record_TargetBinding[] {
    if (origin.kind !== RecordKinds.CallSite) return [];
    return origin.applicableBindingIds.flatMap((id) => {
      const binding = this.#records.get(id);
      return binding?.kind === RecordKinds.TargetBinding &&
        binding.referenceId === origin.targetReferenceId &&
        (this.#resolvedContext || binding.contextId === undefined) &&
        this.#records.has(binding.callableId)
        ? [binding]
        : [];
    });
  }

  #primaryEvidence(record: SirRecord): boolean {
    return record.evidenceIds.some((id) => {
      const evidence = this.#records.get(id);
      return (
        evidence?.kind === RecordKinds.SourceSpan &&
        evidence.revisionId === this.#snapshot.sourceRevisionId
      );
    });
  }

  #compositionPath(ancestor: string, member: string): readonly string[] {
    const witnesses = [];
    const seen = new Set<string>();
    let association = this.#composition.get(member);
    while (association !== undefined) {
      if (seen.has(association.id)) throw new ProjectionScopeError('Canonical containment cycles');
      seen.add(association.id);
      witnesses.push(association.id);
      if (association.sourceId === ancestor) return witnesses;
      association = this.#composition.get(association.sourceId);
    }
    return [];
  }

  static #matches(
    kind: Association['kind'],
    lens: ArchitectureLens,
    perspective: Perspective,
  ): boolean {
    switch (lens) {
      case 'capabilities':
        return kind === AssociationKinds.ExposesOperation;
      case 'implementations':
        return kind === AssociationKinds.ImplementedBy;
      case 'structure':
        if (kind === AssociationKinds.Declares) return perspective === 'implementation';
        return registry.associations[kind].disposition === 'containment';
    }
  }
}
