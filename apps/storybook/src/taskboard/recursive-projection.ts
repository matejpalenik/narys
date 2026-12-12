import registry from '@narys/projection/mapping-registry.json';
import pins from '@narys/projection/policy-pins.json';
import type {
  Edge,
  FlowInventory,
  GraphScene,
  Lens,
  MemberEntry,
  NavigationAction,
  Port,
  PrimaryNode,
  ProjectionRequest,
  RecordSet,
  RelationContribution,
  RelationFamily,
  RelationWitness,
} from '@narys/projection/model';
import type { Snapshot, SirRecord, Association, Record_CallSite } from '@narys/semantic-model';
import {
  readLegacyRequest,
  readLegacyScene,
  type ProjectionProvider,
  type SceneAction,
  type SceneDestination,
  type SceneLocation,
} from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';

type Child = { readonly id: string; readonly support?: string };
type Binding = {
  readonly target: string;
  readonly witness: Extract<RelationWitness, { kind: 'binding' }>;
};
type Candidate = {
  source: string;
  target: string;
  family: RelationFamily;
  witness: RelationWitness;
  modality: RelationContribution['modality'];
  qualifiers?: readonly string[];
};

class TaskBoardFixture {
  private constructor() {}

  public static async digest(this: void, text: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  public static async key(this: void, kind: string, value: unknown): Promise<string> {
    return `${kind}:${await TaskBoardFixture.digest(JSON.stringify(TaskBoardFixture.#normalized(value)))}`;
  }

  public static freezeSnapshot(this: void, snapshot: Snapshot): Snapshot {
    const copy = structuredClone(snapshot);
    function freeze(value: unknown): void {
      if (value && typeof value === 'object') {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
      }
    }
    freeze(copy);
    return copy;
  }

  static #normalized(input: unknown): unknown {
    if (Array.isArray(input)) return input.map(TaskBoardFixture.#normalized);
    if (!input || typeof input !== 'object') return input;
    return Object.fromEntries(
      Object.entries(input)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, value]) => [key, TaskBoardFixture.#normalized(value)]),
    );
  }
}

export const digest = TaskBoardFixture.digest;
export const freezeSnapshot = TaskBoardFixture.freezeSnapshot;

function append<T>(map: Map<string, T[]>, id: string, item: T) {
  const existing = map.get(id);
  if (existing) existing.push(item);
  else map.set(id, [item]);
}

/** Contextless inline projection for a pinned, independently validated fixture. */
export class RecursiveProjection implements ProjectionProvider {
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #structural: Map<string, Child[]> = new Map<string, Child[]>();
  readonly #exposure: Map<string, Child[]> = new Map<string, Child[]>();
  readonly #behaviours: Map<string, Child[]> = new Map<string, Child[]>();
  readonly #implementations: Map<string, Child[]> = new Map<string, Child[]>();
  readonly #relations: Candidate[] = [];
  readonly #transitions: Extract<SirRecord, { kind: typeof RecordKinds.ControlFlowTransition }>[] =
    [];
  readonly #roles = new Map<
    string,
    Extract<SirRecord, { kind: typeof RecordKinds.SemanticRoleClaim }>[]
  >();
  public readonly manifest: Map<string, readonly string[]> = new Map<string, readonly string[]>();
  readonly #pages: Map<string, { readonly binding: string; readonly start: number }> = new Map<
    string,
    { readonly binding: string; readonly start: number }
  >();

  public constructor(readonly snapshot: Snapshot) {
    this.#records = new Map(snapshot.records.map((record) => [record.id, record]));
    for (const record of snapshot.records) {
      if ('placement' in record && record.placement) {
        const owner =
          record.placement.kind === 'child' ? record.placement.parentId : record.ownerId;
        if (owner) append(this.#behaviours, owner, { id: record.id });
      }
      if (record.kind === RecordKinds.ControlPoint)
        append(this.#behaviours, record.regionId, { id: record.id });
      if (record.kind === RecordKinds.ControlFlowTransition) this.#transitions.push(record);
      if (record.kind === RecordKinds.SemanticRoleClaim)
        append(this.#roles, record.subjectId, record);
    }
    for (const association of snapshot.associations) this.#indexAssociation(association);
    for (const record of snapshot.records)
      if (record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment)
        this.#indexReceiver(record);
  }

  #indexAssociation(relation: Association): void {
    const { kind, id, sourceId, targetId } = relation;
    const membership =
      kind === AssociationKinds.StructuralPart ||
      kind === AssociationKinds.Frontend.HasInterfaceElement ||
      kind === AssociationKinds.Frontend.OffersUserAction
        ? this.#structural
        : kind === AssociationKinds.ExposesOperation
          ? this.#exposure
          : kind === AssociationKinds.ImplementedBy
            ? this.#implementations
            : undefined;
    if (membership) append(membership, sourceId, { id: targetId, support: id });
    if (
      kind === AssociationKinds.DependsOn ||
      kind === AssociationKinds.ImplementedBy ||
      kind === AssociationKinds.ExposesOperation
    )
      this.#relations.push({
        source: sourceId,
        target: targetId,
        family:
          kind === AssociationKinds.DependsOn
            ? 'dependency'
            : kind === AssociationKinds.ImplementedBy
              ? 'implementation'
              : 'capability',
        witness: { kind: 'association', associationKind: kind, associationId: id },
        modality:
          kind === AssociationKinds.ImplementedBy ? 'possible-implementation' : 'static-relation',
      });
  }

  #indexReceiver(
    assessment: Extract<
      SirRecord,
      { kind: typeof RecordKinds.FrontendBackendBridge.ReceiverAssessment }
    >,
  ): void {
    const data = assessment.extensions;
    const outgoing = data?.[ExtensionFields.FrontendBackendBridge.AssessedRequest];
    const receivers = data?.[ExtensionFields.FrontendBackendBridge.ReceivingOperation];
    const applications = data?.[ExtensionFields.FrontendBackendBridge.ReceivingApplication];
    const paths = data?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath];
    if (
      assessment.contextId ||
      data?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution]?.[0] !== 'resolved' ||
      outgoing?.length !== 1 ||
      receivers?.length !== 1 ||
      applications?.length !== 1 ||
      paths?.length !== 1 ||
      !data[ExtensionFields.FrontendBackendBridge.RequestEvidence]?.length ||
      !data[ExtensionFields.FrontendBackendBridge.ApplicationContextEvidence]?.length ||
      !data[ExtensionFields.FrontendBackendBridge.ReceivingOperationEvidence]?.length
    )
      return;
    const request = this.#read(outgoing[0]);
    const receiver = this.#read(receivers[0]);
    const path = this.#read(paths[0]);
    if (
      request.kind !== RecordKinds.Frontend.OutboundHttpRequest ||
      receiver.kind !== RecordKinds.Operation ||
      path.kind !== RecordKinds.BehaviorPath
    )
      return;
    const source = request.extensions?.[ExtensionFields.Frontend.RequestCallSite]?.[0];
    const method = request.extensions?.[ExtensionFields.Frontend.OutboundRequestMethod]?.[0];
    if (
      !source ||
      path.leadingCallSiteId !== source ||
      !method ||
      method !== receiver.extensions?.[ExtensionFields.Backend.HttpMethod]?.[0]
    )
      return;
    const initiates = this.snapshot.associations.find(
      (edge) =>
        edge.kind === AssociationKinds.Frontend.CanInitiateOutboundRequest &&
        edge.sourceId === path.id &&
        edge.targetId === request.id,
    );
    const exposed = this.snapshot.associations.find(
      (edge) =>
        edge.kind === AssociationKinds.Backend.ExposesHttpOperation &&
        edge.targetId === receiver.id,
    );
    if (!initiates || !exposed) return;
    const registration = this.snapshot.associations.find(
      (edge) =>
        edge.kind === AssociationKinds.Backend.HasRouteRegistration &&
        edge.sourceId === applications[0] &&
        edge.targetId === exposed.sourceId,
    );
    if (
      !registration ||
      this.snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
          record.extensions?.[ExtensionFields.FrontendBackendBridge.AssessedRequest]?.includes(
            outgoing[0],
          ),
      ).length !== 1
    )
      return;
    this.#relations.push({
      source,
      target: receiver.id,
      family: 'request',
      modality: 'configured',
      qualifiers: [path.id],
      witness: {
        kind: 'qualified',
        recordKind: assessment.kind,
        recordId: assessment.id,
        orderedWitness: [
          path.id,
          initiates.id,
          request.id,
          assessment.id,
          registration.id,
          exposed.id,
        ],
      },
    });
  }

  #read(id: string): SirRecord {
    const record = this.#records.get(id);
    if (!record) throw new Error(`Unknown canonical record ${id}`);
    return record;
  }

  #label(id: string): Pick<MemberEntry, 'label' | 'labelBasis'> {
    const node = this.#read(id);
    if (node.descriptiveName) {
      const http =
        node.kind === RecordKinds.Operation &&
        node.facets?.some((facet) => facet.kind === FacetKinds.Backend.HttpOperation)
          ? node.writtenExpression
          : undefined;
      return {
        label: http ? `${node.descriptiveName} · ${http}` : node.descriptiveName,
        labelBasis: 'descriptive-name',
      };
    }
    if (node.kind === RecordKinds.Callable && node.callableName)
      return { label: node.callableName, labelBasis: 'technical-name' };
    return { label: node.kind, labelBasis: 'registered-kind' };
  }

  #children(id: string): readonly Child[] {
    const record = this.#read(id);
    const candidates = [
      ...(this.#structural.get(id) ?? []),
      ...(this.#exposure.get(id) ?? []),
      ...(this.#implementations.get(id) ?? []),
      ...(this.#behaviours.get(id) ?? []),
      ...(record.kind === RecordKinds.BehaviorGroup ? record.memberIds.map((id) => ({ id })) : []),
    ];
    const placed = new Map(
      candidates
        .filter(({ id }) => registry.recordKinds[this.#read(id).kind].projectionKind !== null)
        .map((child) => [child.id, child]),
    );
    return [...placed.values()];
  }

  #target(record: Record_CallSite): Binding[] {
    const witnesses = new Map<string, Binding>();
    for (const id of record.applicableBindingIds) {
      const binding = this.#read(id);
      if (
        binding.kind !== RecordKinds.TargetBinding ||
        binding.contextId ||
        binding.referenceId !== record.targetReferenceId ||
        (binding.bindingLevel !== 'declared' && binding.bindingLevel !== 'implementation')
      )
        continue;
      const witnessKey = `${binding.callableId}:${binding.bindingLevel}`;
      const previous = witnesses.get(witnessKey);
      witnesses.set(witnessKey, {
        target: binding.callableId,
        witness: {
          kind: 'binding',
          callSiteId: record.id,
          writtenReferenceId: record.targetReferenceId,
          bindingIds: [...(previous?.witness.bindingIds ?? []), id].sort(),
          level: binding.bindingLevel,
        },
      });
    }
    return [...witnesses.values()];
  }

  #lens(id: string): Lens {
    const kind = this.#read(id).kind;
    if (kind === RecordKinds.Operation) return 'implementations';
    if (kind === RecordKinds.Callable) return 'body';
    if (kind === RecordKinds.BehaviorGroup) return 'summary';
    if (this.#exposure.has(id)) return 'capabilities';
    return this.#behaviours.has(id) ? 'behaviour' : 'structure';
  }

  async #set(ids: Iterable<string>): Promise<RecordSet> {
    const unique = [...new Set(ids)].sort();
    if (unique.length <= 256) return { kind: 'inline', ids: unique };
    const hash = await TaskBoardFixture.digest(JSON.stringify(unique));
    const handle = `fixture:${hash}`;
    this.manifest.set(handle, unique);
    return { kind: 'manifest', count: unique.length, digest: hash, handle };
  }

  #support(id: string): ('fixture' | 'inferred' | 'deterministic' | 'source-supported')[] {
    const relation = this.snapshot.provenance.associations.find(
      (item) => item.associationId === id,
    );
    const sources =
      relation?.supports ??
      this.snapshot.provenance.facts
        .filter((item) => item.subjectId === id)
        .flatMap((item) => item.supports);
    return [...new Set(sources.filter((item) => !item.contextId).map((item) => item.basis))].sort();
  }

  public async initial(anchor: string, label: string): Promise<SceneLocation<ProjectionRequest>> {
    const request = readLegacyRequest({
      schemaVersion: pins.version,
      scope: {
        snapshotId: this.snapshot.snapshotId,
        anchor: { kind: 'record', recordId: anchor },
        lens: 'structure',
        perspective: 'architecture',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      detail: 'overview',
      mode: 'architecture',
      budget: { maxPrimary: 256, maxNodes: 512, maxEdges: 1024 },
      expandedNodeIds: [],
    });
    return {
      label,
      request,
      sceneId: await TaskBoardFixture.key('scene', [
        await TaskBoardFixture.key('scope', request.scope),
        request.detail,
        request.mode,
        request.budget,
        [],
        null,
      ]),
    };
  }

  public actions(
    scene: Awaited<ReturnType<RecursiveProjection['load']>>,
  ): readonly SceneAction<ProjectionRequest>[] {
    if (scene.kind !== 'graph') {
      return scene.page.nextCursor
        ? [
            {
              label: 'More members',
              destination: {
                label: 'Scope members',
                request: { ...scene.request, cursor: scene.page.nextCursor },
              },
              treatment: 'inline',
            },
          ]
        : [];
    }
    return scene.nodes.flatMap((node) => {
      if (node.identity !== 'primary' || !node.navigation.length) return [];
      const expanded = node.mode === 'expanded';
      const hidden = new Set([node.id]);
      for (const child of scene.nodes)
        if (child.identity === 'primary' && child.parentNodeId && hidden.has(child.parentNodeId))
          hidden.add(child.id);
      const expandedNodeIds = expanded
        ? scene.request.expandedNodeIds.filter((id) => !hidden.has(id))
        : [...scene.request.expandedNodeIds, node.id];
      const reference = node.navigation.every((action) => action.kind === 'follow-reference');
      return [
        {
          label: `${expanded ? 'Collapse' : reference ? 'Reveal implementation from' : 'Expand'} ${node.label}`,
          destination: {
            label: this.#label(
              scene.request.scope.anchor.kind === 'record'
                ? scene.request.scope.anchor.recordId
                : node.primaryId,
            ).label,
            request: { ...scene.request, expandedNodeIds: expandedNodeIds.sort() },
          },
          selection: { kind: 'node' as const, id: node.id },
          treatment: 'inline' as const,
          disclosureExpanded: expanded,
          targetOnly: reference,
        },
      ];
    });
  }

  public async load(location: Pick<SceneDestination, 'request'>, signal: AbortSignal) {
    signal.throwIfAborted();
    const request = readLegacyRequest(location.request);
    if (
      request.scope.snapshotId !== this.snapshot.snapshotId ||
      request.scope.policyDigest !== pins.policyDigest ||
      request.scope.context.kind !== 'contextless' ||
      request.scope.route.length ||
      request.scope.anchor.kind !== 'record' ||
      this.snapshot.contexts.length
    )
      throw new Error('The local fixture supports contextless direct-record exploration.');
    const root = request.scope.anchor.recordId;
    const scopeId = await TaskBoardFixture.key('scope', request.scope);
    const sceneId = await TaskBoardFixture.key('scene', [
      scopeId,
      request.detail,
      request.mode,
      request.budget,
      [...request.expandedNodeIds].sort(),
      request.cursor ?? null,
    ]);
    const opened = new Set(request.expandedNodeIds);
    const nodes: PrimaryNode[] = [];
    const visible = new Map<string, PrimaryNode>();
    const hidden = new Map<string, string>();
    const all = new Set<string>();
    const visibleBindings: Candidate[] = [];

    const members = (id: string, seen = new Set<string>()): Set<string> => {
      if (seen.has(id)) return seen;
      seen.add(id);
      for (const child of this.#children(id)) members(child.id, seen);
      return seen;
    };
    const visit = async (
      child: Child,
      parent?: string,
      trail: readonly string[] = [],
    ): Promise<void> => {
      const record = this.#read(child.id);
      const styles = registry.recordKinds[record.kind];
      if (!styles.projectionKind || visible.has(child.id) || trail.includes(child.id)) return;
      const id = await TaskBoardFixture.key('node', [scopeId, 'primary', child.id]);
      const direct = this.#children(child.id);
      const bindings = record.kind === RecordKinds.CallSite ? this.#target(record) : [];
      const references = bindings.filter((binding) => !trail.includes(binding.target));
      const expandable = direct.length > 0 || references.length > 0;
      const expanded = expandable && opened.has(id);
      const represented = members(child.id);
      for (const member of represented) {
        all.add(member);
        if (!hidden.has(member)) hidden.set(member, id);
      }
      const navigation: NavigationAction[] = direct.length
        ? [{ kind: 'expand-inline', anchorId: child.id, lens: this.#lens(child.id) }]
        : [];
      for (const { target, witness } of references)
        navigation.push({
          kind: 'follow-reference',
          targetId: target,
          lens: 'body',
          perspective: 'behaviour',
          detail: 'detailed',
          supportIds: witness.bindingIds,
        });
      const gaps = this.snapshot.coverage
        .filter(
          (coverage) =>
            coverage.subjectId === child.id ||
            ('ownerId' in record && coverage.subjectId === record.ownerId),
        )
        .flatMap((coverage) => coverage.gapIds);
      const classes = 'facets' in record ? (record.facets ?? []) : [];
      const specialization = classes
        .map(({ kind }) => registry.facets[kind])
        .find((facet) => facet.disposition === 'specialize' && facet.iconOverride);
      const node = {
        id,
        identity: 'primary',
        kind: styles.projectionKind,
        recordKind: record.kind,
        variant: specialization?.variant ?? styles.variant,
        ...this.#label(child.id),
        primaryId: child.id,
        mode: expanded ? 'expanded' : expandable ? 'collapsed' : 'leaf',
        ...(parent ? { parentNodeId: parent } : {}),
        represented: await this.#set(represented),
        endpointMembers: await this.#set([child.id]),
        contributingRecordIds: [],
        membershipSupportIds: child.support ? [child.support] : [],
        facets: classes.map(({ kind }) => kind),
        roles: (this.#roles.get(child.id) ?? []).map((role) => ({
          claimId: role.id,
          roleIri: role.roleIri,
          basis: role.basis,
        })),
        supportBases: this.#support(child.id),
        navigation,
        disclosures: [
          ...(expandable && !expanded ? [{ reason: 'opaque-interior', subjectId: child.id }] : []),
          ...(gaps.length
            ? [{ reason: 'analysis-gap', subjectId: child.id, related: await this.#set(gaps) }]
            : []),
          ...(record.kind === RecordKinds.CallSite && !bindings.length
            ? [{ reason: 'unresolved-target', subjectId: child.id }]
            : []),
        ],
      } as PrimaryNode; // The pinned scene schema checks the registry's kind/variant pairs.
      visible.set(child.id, node);
      nodes.push(node);
      for (const { target, witness } of bindings)
        visibleBindings.push({
          source: child.id,
          target,
          family: 'invocation',
          witness,
          modality:
            witness.level === 'implementation' ? 'possible-implementation' : 'declared-target',
        });
      if (expanded) {
        for (const member of direct) await visit(member, id, [...trail, child.id]);
        for (const binding of references)
          await visit({ id: binding.target, support: binding.witness.bindingIds[0] }, id, [
            ...trail,
            child.id,
          ]);
      }
    };
    const roots = this.#children(root);
    for (const child of roots) await visit(child, undefined, [root]);
    const owner = (id: string) => visible.get(id)?.id ?? hidden.get(id);
    for (const id of all) {
      const visual = owner(id);
      if (!visual) throw new Error(`Missing represented member placement for ${id}`);
    }
    for (const [index, node] of nodes.entries()) {
      nodes[index] = {
        ...node,
        endpointMembers: await this.#set([...all].filter((member) => owner(member) === node.id)),
      };
    }
    const ports: Port[] = [];
    const edges: Edge[] = [];
    const incident: string[] = [];
    const internal: string[] = [];
    for (const transition of this.#transitions) {
      const {
        id,
        ownerId,
        sourceId,
        targetId,
        transitionKind,
        guardId,
        caseExpression,
        cleanup,
        contextId,
      } = transition;
      if (contextId || (!all.has(sourceId) && !all.has(targetId))) continue;
      const from = owner(sourceId),
        to = owner(targetId);
      if (!from || !to)
        throw new Error('A callable body is missing an applicable control-flow endpoint.');
      incident.push(id);
      if (from === to && (!visible.has(sourceId) || !visible.has(targetId))) {
        internal.push(id);
        continue;
      }
      const endpoints = await Promise.all(
        (
          [
            ['out', from, sourceId],
            ['in', to, targetId],
          ] as const
        ).map(async ([direction, nodeId, endpointId]) => ({
          id: await TaskBoardFixture.key('port', [scopeId, nodeId, endpointId, direction, id]),
          nodeId,
          endpointId,
          direction,
          transitionId: id,
          reason: visible.has(endpointId) ? ('visible' as const) : ('collapsed' as const),
        })),
      );
      ports.push(...endpoints);
      edges.push({
        kind: 'control-flow',
        id: await TaskBoardFixture.key('edge', [scopeId, id, ...endpoints.map((port) => port.id)]),
        derivation: 'direct',
        scopeRelation: 'internal',
        sourcePortId: endpoints[0].id,
        targetPortId: endpoints[1].id,
        transitionId: id,
        ownerId,
        qualifier: {
          transitionKind,
          ...(guardId && { guardId }),
          ...(caseExpression && { caseExpression }),
          ...(cleanup && { cleanup }),
        },
        supportBases: this.#support(id),
      });
    }
    for (const candidate of [...this.#relations, ...visibleBindings]) {
      const { source, target, family, witness, modality, qualifiers } = candidate;
      const from = owner(source),
        to = owner(target);
      if (!from || !to || from === to) continue;
      // A coarse dependency is enough when neither request participant has been disclosed.
      if (family === 'request' && !visible.has(source) && !visible.has(target)) continue;

      const supportIds =
        witness.kind === 'association'
          ? [witness.associationId]
          : witness.kind === 'binding'
            ? witness.bindingIds
            : [witness.recordId];
      const contribution: RelationContribution = {
        sourceId: source,
        targetId: target,
        scopeRelation: 'internal',
        modality,
        witness,
        supportBases: [...new Set(supportIds.flatMap((id) => this.#support(id)))],
        contextIds: [],
        qualifierIds: qualifiers ?? [],
      };
      edges.push({
        kind: 'relation',
        id: await TaskBoardFixture.key('edge', [scopeId, from, to, witness]),
        family,
        derivation: witness.kind === 'association' ? 'direct' : 'derived',
        sourceNodeId: from,
        targetNodeId: to,
        contributions: [contribution],
      });
    }
    const common = {
      schemaVersion: request.schemaVersion,
      request,
      scopeId,
      sceneId,
      sourceStatus: 'fixture' as const,
      coverage: this.snapshot.coverage.filter((item) => visible.has(item.subjectId)),
      scopeMembers: await this.#set(all),
      disclosures: [],
    };
    const inventory: FlowInventory = {
      incident: await this.#set(incident),
      hiddenInternal: await this.#set(internal),
      omitted: await this.#set([]),
      internalReachability: 'not-projected',
    };
    const budget = request.budget;
    if (
      nodes.length > Math.min(budget.maxNodes, budget.maxPrimary) ||
      edges.length > budget.maxEdges
    ) {
      const entries: MemberEntry[] = roots.map(({ id }) => ({
        recordId: id,
        recordKind: this.#read(id).kind,
        ...this.#label(id),
        navigation: [
          {
            kind: 'open-focus',
            anchorId: id,
            lens: this.#lens(id),
            perspective: 'architecture',
            detail: 'overview',
          },
        ],
      }));
      const binding = await TaskBoardFixture.key('page', [
        scopeId,
        request.detail,
        request.mode,
        budget,
        [...opened].sort(),
      ]);
      const cursor = request.cursor ? this.#pages.get(request.cursor) : undefined;
      if (request.cursor && cursor?.binding !== binding)
        throw new Error('The membership cursor belongs to a different projection.');
      const start = cursor?.start ?? 0;
      const end = start + budget.maxPrimary;
      const next =
        end < entries.length ? await TaskBoardFixture.key('cursor', [binding, end]) : undefined;
      if (next) this.#pages.set(next, { binding, start: end });
      return readLegacyScene({
        ...common,
        kind: 'member-list',
        reason: 'budget',
        disclosures: [{ reason: 'budget-omission' }],
        page: {
          entries: entries.slice(start, end),
          totalKnown: entries.length,
          ...(next && { nextCursor: next }),
        },
        flowInventory: {
          ...inventory,
          hiddenInternal: await this.#set([]),
          omitted: await this.#set(incident),
        },
      });
    }
    const scene: GraphScene = {
      ...common,
      kind: 'graph',
      nodes,
      ports,
      edges,
      flowInventory: inventory,
    };
    signal.throwIfAborted();
    return readLegacyScene(scene);
  }
}
