import type {
  BoundaryNode,
  Disclosure,
  FlowEdge,
  GraphScene,
  MemberEntry,
  MemberListScene,
  NavigationAction,
  Port,
  ProjectionRequest,
  RecordSet,
  RelationEdge,
  RoleAnnotation,
  SupportBasis,
} from '../contract/generated/model';
import pins from '../contract/generated/policy-pins.json';
import registry from '../mapping-registry.json';
import type { Record_ControlFlowTransition, SirRecord } from '@narys/sir';
import type { ReadableSirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';
import { ProjectionKeys } from './projection-keys';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { ProjectionPaging, type ProjectionPagingContext } from './projection-paging';
import {
  type ArchitectureLens,
  ProjectionNavigation,
  ProjectionScopeError,
} from './projection-navigation';

export { ProjectionScopeError } from './projection-navigation';

interface ProjectionPlacement {
  readonly id: string;
  readonly primaryId: string;
  readonly mode: 'leaf' | 'collapsed' | 'expanded';
  readonly parentNodeId?: string;
  readonly kind: string;
  readonly variant: string;
  readonly recordKind: SirRecord['kind'];
  readonly identity: 'primary';
  readonly label: string;
  readonly labelBasis: MemberEntry['labelBasis'];
  readonly represented: RecordSet;
  readonly endpointMembers: RecordSet;
  readonly contributingRecordIds: readonly string[];
  readonly membershipSupportIds: readonly string[];
  readonly facets: readonly string[];
  readonly supportBases: readonly SupportBasis[];
  readonly roles: readonly RoleAnnotation[];
  readonly navigation: readonly NavigationAction[];
  readonly disclosures: readonly Disclosure[];
}

type GraphCandidate = Omit<GraphScene, 'nodes'> & {
  readonly nodes: readonly (BoundaryNode | ProjectionPlacement)[];
};
type SceneCommon = Omit<GraphScene, 'nodes' | 'ports' | 'edges' | 'kind' | 'flowInventory'>;

/** An immutable inventory already checked against the snapshot's authorized Git revision. */
export interface ProjectionInventory {
  readonly id: string;
  readonly trackedPaths: ReadonlySet<string>;
}

/** Derives scenes from a revision-pinned set of SIR records and assertion supports. */
export class SirProjection {
  private readonly records: ReadonlyMap<string, SirRecord>;
  private readonly children = new Map<string, string[]>();
  private readonly roles = new Map<string, RoleAnnotation[]>();
  private readonly gaps = new Map<string, string[]>();
  private readonly support = new Map<string, Set<SupportBasis>>();
  private readonly unsupportedContext: boolean;
  private readonly navigation: ProjectionNavigation;
  private readonly paging: ProjectionPaging;
  private readonly manifests = new Map<string, readonly string[]>();

  constructor(
    private readonly snapshot: ReadableSirSnapshot,
    private readonly sourceStatus: GraphScene['sourceStatus'],
    paging?: ProjectionPagingContext,
    private readonly inventory?: ProjectionInventory,
  ) {
    this.paging = new ProjectionPaging(paging);
    this.records = new Map(snapshot.records.map((record) => [record.id, record]));
    this.navigation = new ProjectionNavigation(snapshot, this.records);
    let unsupportedContext = snapshot.contexts.some(
      ({ kind }) => kind !== 'application-resolution',
    );
    for (const record of snapshot.records) {
      if (record.contextId !== undefined && !this.qualifiedInWorkflow(record))
        unsupportedContext = true;
      if ('placement' in record && record.placement?.kind === 'child')
        this.append(this.children, record.placement.parentId, record.id);
      if (record.kind === 'ControlPoint') this.append(this.children, record.regionId, record.id);
      if (record.kind === 'AnalysisGap') this.append(this.gaps, record.subjectId, record.id);
      if (record.kind === 'SemanticRoleClaim') {
        this.append(this.roles, record.subjectId, {
          claimId: record.id,
          roleIri: record.roleIri,
          basis: record.basis,
        });
      }
    }
    for (const fact of snapshot.provenance.facts) {
      if (
        fact.supports.some(({ contextId }) => contextId !== undefined) &&
        !this.qualifiedInWorkflow(this.records.get(fact.subjectId))
      )
        unsupportedContext = true;
      this.registerSupport(fact.subjectId, fact.supports);
    }
    for (const relation of snapshot.provenance.associations) {
      if (relation.supports.some(({ contextId }) => contextId !== undefined))
        unsupportedContext = true;
      this.registerSupport(relation.associationId, relation.supports);
    }
    this.unsupportedContext = unsupportedContext;
  }

  /** Builds an exact control-flow or capability scene. The transport boundary validates mapped variants. */
  scene(request: ProjectionRequest): GraphCandidate | MemberListScene {
    this.manifests.clear();
    const { scope } = request;
    if (
      request.schemaVersion !== pins.version ||
      scope.policyVersion !== pins.version ||
      scope.policyDigest !== pins.policyDigest ||
      scope.snapshotId !== this.snapshot.snapshotId ||
      request.budget.maxPrimary > request.budget.maxNodes
    )
      throw new ProjectionScopeError('Incompatible projection request');
    if (scope.context.kind !== 'contextless' || this.unsupportedContext) {
      throw new ProjectionScopeError('The selected analysis context is unavailable');
    }
    if (scope.anchor.kind === 'workspace-index')
      return this.workspaceIndex(request, scope.anchor.inventoryId);
    const root = this.record(scope.anchor.recordId);
    this.navigation.verifyRoute(scope.route, root.id);
    const scopeId = ProjectionKeys.scope(scope);
    if (
      scope.lens === 'workflow' &&
      scope.perspective === 'workflow' &&
      (request.mode === 'architecture' || request.mode === 'membership')
    ) {
      if (root.kind !== 'System' && root.kind !== 'WorkflowDefinition')
        throw new ProjectionScopeError('Workflow navigation requires a system or workflow anchor');
      return this.workflow(request, scopeId, root.id);
    }
    if (scope.lens === 'referenced-target') {
      if (scope.route.at(-1)?.kind !== 'referenced-target')
        throw new ProjectionScopeError('Reference navigation requires a witnessed target');
      if (request.mode === 'control-flow' && root.kind === 'Callable')
        return this.flow(request, scopeId, this.navigation.body(root.id));
      if (request.mode === 'control-flow' && 'placement' in root && root.placement !== undefined)
        return this.flow(request, scopeId, root.id);
      if (request.mode === 'membership' && root.kind === 'BehaviorGroup') {
        return this.fallback(
          this.common(request, scopeId, root.id, new Set(root.memberIds)),
          root.id,
          root.memberIds,
          'requested-membership',
        );
      }
      if (request.mode === 'architecture' || request.mode === 'membership')
        return this.architecture(
          request,
          scopeId,
          root.id,
          root.kind === 'Operation' ? 'implementations' : 'structure',
        );
    }
    if (request.mode === 'control-flow' && scope.lens === 'body')
      return this.flow(request, scopeId, this.navigation.body(root.id));
    if (
      request.mode === 'control-flow' &&
      scope.lens === 'behaviour' &&
      'placement' in root &&
      root.placement !== undefined
    ) {
      return this.flow(request, scopeId, root.id);
    }
    if (
      (request.mode === 'architecture' || request.mode === 'membership') &&
      (scope.lens === 'capabilities' ||
        scope.lens === 'structure' ||
        scope.lens === 'implementations')
    ) {
      if (scope.lens === 'implementations' && root.kind !== 'Operation')
        throw new ProjectionScopeError('Implementation navigation requires an operation anchor');
      return this.architecture(request, scopeId, root.id, scope.lens);
    }
    if (
      request.mode === 'membership' &&
      scope.lens === 'summary' &&
      root.kind === 'BehaviorGroup'
    ) {
      if (request.expandedNodeIds.length !== 0)
        throw new ProjectionScopeError('This scope is a membership list');
      const members = new Set<string>(root.memberIds);
      return this.fallback(
        this.common(request, scopeId, root.id, members),
        root.id,
        root.memberIds,
        'requested-membership',
      );
    }
    throw new ProjectionScopeError('The selected projection lens is unavailable');
  }

  private qualifiedInWorkflow(record: SirRecord | undefined): boolean {
    return record?.kind === 'TargetBinding' || record?.kind === 'WorkflowTransition';
  }

  private workflow(
    request: ProjectionRequest,
    scopeId: string,
    root: string,
  ): GraphCandidate | MemberListScene {
    if (request.expandedNodeIds.length > 0)
      throw new ProjectionScopeError(
        'Workflow steps open their canonical participation by reference',
      );
    const membership = this.navigation.workflowMembers(root);
    const members = new Set([root, ...membership.map(({ id }) => id)]);
    const common = this.common(request, scopeId, root, members);
    const gaps = this.gaps.get(this.snapshot.sourceRevisionId);
    const coverage =
      gaps === undefined
        ? common
        : {
            ...common,
            disclosures: [
              {
                reason: 'analysis-gap',
                subjectId: this.snapshot.sourceRevisionId,
                related: this.set(gaps),
              } as const,
            ],
          };
    if (request.mode === 'membership')
      return this.fallback(
        coverage,
        root,
        membership.map(({ id }) => id),
        'requested-membership',
      );
    const nodes = [
      this.primary(common, root, 'leaf', [root]),
      ...membership.map((member) => ({
        ...this.primary(common, member.id, 'leaf', [member.id]),
        membershipSupportIds: [member.id],
        navigation:
          member.kind === 'WorkflowDefinition'
            ? [
                {
                  kind: 'open-focus',
                  anchorId: member.id,
                  lens: 'workflow',
                  perspective: 'workflow',
                  detail: 'overview',
                } as const,
              ]
            : this.navigation.referenceActions(member),
      })),
    ];
    const placements = new Map(nodes.map((node) => [node.primaryId, node.id]));
    const edges: RelationEdge[] = [];
    for (const transition of this.snapshot.records) {
      if (transition.kind !== 'WorkflowTransition' || transition.workflowId !== root) continue;
      const sourceNodeId = placements.get(transition.fromStepId);
      const targetNodeId = placements.get(transition.toStepId);
      if (sourceNodeId === undefined || targetNodeId === undefined)
        throw new ProjectionScopeError('Workflow transition has an unavailable step');
      const family = {
        invocation: 'invocation',
        local: 'selected-trace',
        request: 'request',
        handoff: 'communication',
      } as const;
      const edge = {
        kind: 'relation',
        family: family[transition.progressionKind],
        derivation: 'derived',
        sourceNodeId,
        targetNodeId,
        contributions: [
          {
            sourceId: transition.fromStepId,
            targetId: transition.toStepId,
            scopeRelation: 'internal',
            modality: 'static-relation',
            witness: {
              kind: 'qualified',
              recordKind: 'WorkflowTransition',
              recordId: transition.id,
              orderedWitness: [
                transition.witnessId,
                ...(transition.invocationId === undefined ? [] : [transition.invocationId]),
              ],
            },
            supportBases: this.bases(transition.id),
            contextIds: transition.contextId === undefined ? [] : [transition.contextId],
            qualifierIds: transition.conditionEvidenceIds,
          },
        ],
      } as const satisfies Omit<RelationEdge, 'id'>;
      edges.push({ ...edge, id: ProjectionKeys.relation(scopeId, edge) });
    }
    if (this.exceeds(request, members.size, nodes.length, edges.length))
      return this.fallback(
        coverage,
        root,
        membership.map(({ id }) => id),
      );
    if (request.cursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    return {
      ...this.presentCoverage(coverage, members),
      kind: 'graph',
      nodes: this.sort(nodes),
      edges: this.sort(edges),
      ports: [],
    };
  }

  private workspaceIndex(request: ProjectionRequest, inventoryId: string): MemberListScene {
    const inventory = this.inventory;
    if (
      inventory?.id !== inventoryId ||
      request.scope.lens !== 'workspace-index' ||
      request.mode !== 'membership' ||
      request.scope.route.length !== 0 ||
      request.expandedNodeIds.length !== 0
    )
      throw new ProjectionScopeError('The workspace inventory selection is unavailable');
    const members = new Set<string>();
    for (const record of this.records.values()) {
      if (record.kind !== 'SourceModule') continue;
      if (
        !registry.recordKinds.SourceModule.perspectives.some((p) => p === request.scope.perspective)
      )
        continue;
      if (
        record.evidenceIds.some((id) => {
          const span = this.records.get(id);
          return (
            span?.kind === 'SourceSpan' &&
            span.revisionId === this.snapshot.sourceRevisionId &&
            inventory.trackedPaths.has(span.path)
          );
        })
      )
        members.add(record.id);
    }
    const root = this.snapshot.sourceRevisionId;
    const scope = this.common(request, ProjectionKeys.scope(request.scope), root, members);
    return this.fallback(scope, root, [...members], 'requested-membership');
  }

  /** Resolves a member set issued by the most recently reconstructed scene. */
  members(set: RecordSet): readonly string[] {
    if (set.kind === 'inline') return set.ids;
    const ids = this.manifests.get(set.handle);
    if (ids === undefined || ids.length !== set.count || this.memberDigest(ids) !== set.digest)
      throw new ProjectionScopeError('Member manifest does not belong to this scene');
    return ids;
  }

  private flow(
    request: ProjectionRequest,
    scopeId: string,
    root: string,
  ): GraphCandidate | MemberListScene {
    const members = this.descendants(root);
    const common = this.common(request, scopeId, root, members);
    const direct = this.children.get(root) ?? [];
    const primary =
      request.detail === 'implementation'
        ? [...members]
        : request.detail === 'overview'
          ? [root]
          : direct;
    const nodes = new Map<string, BoundaryNode | ProjectionPlacement>();
    const owner = new Map<string, ProjectionPlacement>();
    const requested = new Set(request.expandedNodeIds);
    const expansionEnabled = request.detail !== 'implementation';
    const pending: { id: string; parentNodeId?: string }[] = primary
      .toSorted()
      .map((id) => ({ id }));
    for (const { id, parentNodeId } of pending) {
      const placementId = ProjectionKeys.key('node', [scopeId, 'primary', id]);
      const children = this.children.get(id) ?? [];
      const expanded = requested.delete(placementId);
      if (expanded && (!expansionEnabled || children.length === 0))
        throw new ProjectionScopeError('Projection placement has no expandable interior');
      const collapsed =
        !expanded &&
        ((request.detail === 'overview' && parentNodeId === undefined) ||
          (expansionEnabled && children.length > 0));
      const represented = expanded || collapsed ? this.descendants(id) : new Set([id]);
      const projected = this.primary(
        common,
        id,
        expanded ? 'expanded' : collapsed ? 'collapsed' : 'leaf',
        represented,
      );
      const placement: ProjectionPlacement = {
        ...projected,
        ...(parentNodeId === undefined ? {} : { parentNodeId }),
        ...(expanded ? { endpointMembers: this.set([id]) } : {}),
        ...(children.length > 0 &&
        expansionEnabled &&
        (request.scope.lens === 'body' || request.scope.lens === 'referenced-target')
          ? {
              navigation: [
                ...projected.navigation,
                { kind: 'expand-inline', anchorId: id, lens: 'behaviour' },
              ],
            }
          : {}),
      };
      if (nodes.has(placement.id)) throw new ProjectionScopeError('Duplicate flow placement');
      if (expanded) {
        owner.set(id, placement);
        pending.push(...children.map((child) => ({ id: child, parentNodeId: placement.id })));
      } else {
        for (const member of represented) owner.set(member, placement);
      }
      nodes.set(placement.id, placement);
    }
    if (requested.size > 0)
      throw new ProjectionScopeError('Expansion is outside the visible scope');
    const ports: Port[] = [];
    const edges: FlowEdge[] = [];
    const hidden: string[] = [];
    const incident: string[] = [];
    for (const record of this.records.values()) {
      if (
        record.kind !== 'ControlFlowTransition' ||
        (!members.has(record.sourceId) && !members.has(record.targetId))
      )
        continue;
      incident.push(record.id);
      const start = owner.get(record.sourceId);
      if (start?.mode === 'collapsed' && owner.get(record.targetId) === start) {
        hidden.push(record.id);
        continue;
      }
      const from = this.port(scopeId, members, record, 'out', start, nodes);
      const to = this.port(scopeId, members, record, 'in', owner.get(record.targetId), nodes);
      ports.push(from, to);
      const { id, ownerId, transitionKind, guardId, caseExpression, cleanup, contextId } = record;
      edges.push({
        kind: 'control-flow',
        id: ProjectionKeys.key('edge', [scopeId, 'flow', id, from.id, to.id]),
        derivation: 'direct',
        scopeRelation: this.relation(members, record.sourceId, record.targetId),
        sourcePortId: from.id,
        targetPortId: to.id,
        transitionId: id,
        ownerId,
        qualifier: {
          transitionKind,
          ...(guardId === undefined ? {} : { guardId }),
          ...(caseExpression === undefined ? {} : { caseExpression }),
          ...(cleanup === undefined ? {} : { cleanup }),
          ...(contextId === undefined ? {} : { contextId }),
        },
        supportBases: this.bases(id),
      });
    }
    const inventory = {
      incident: this.set(incident),
      internalReachability: 'not-projected' as const,
    };
    if (this.exceeds(request, pending.length, nodes.size, edges.length)) {
      return {
        ...this.fallback(common, root, direct),
        flowInventory: { ...inventory, hiddenInternal: this.set([]), omitted: this.set(incident) },
      };
    }
    if (request.cursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    return {
      ...this.presentCoverage(
        common,
        new Set(
          [...nodes.values()].flatMap((node) =>
            node.identity === 'primary' ? [node.primaryId] : [],
          ),
        ),
      ),
      kind: 'graph',
      nodes: this.sort(nodes.values()),
      ports: this.sort(ports),
      edges: this.sort(edges),
      flowInventory: { ...inventory, hiddenInternal: this.set(hidden), omitted: this.set([]) },
    };
  }

  private architecture(
    request: ProjectionRequest,
    scopeId: string,
    root: string,
    lens: ArchitectureLens,
  ): GraphCandidate | MemberListScene {
    const { perspective } = request.scope;
    const membership = this.navigation.membership(root, lens, perspective);
    const members = new Set([root, ...membership.keys()]);
    const nodes = new Map<string, BoundaryNode | ProjectionPlacement>();
    const expanded = new Set(request.expandedNodeIds);
    const pending: { id: string; support: readonly string[]; parentNodeId?: string }[] = [
      { id: root, support: [] },
      ...[...membership].map(([id, support]) => ({ id, support })),
    ];
    // The focus anchor is contextual. Its direct members are already visible.
    for (const { id, support, parentNodeId } of pending) {
      const key = ProjectionKeys.key('node', [scopeId, 'primary', id]);
      if (nodes.has(key))
        throw new ProjectionScopeError(
          'Overlapping architecture placements require separate routes',
        );
      const inline = expanded.delete(key);
      const children =
        lens === 'structure' && id !== root
          ? this.navigation.membership(id, 'structure', perspective)
          : undefined;
      if (
        inline &&
        (request.mode === 'membership' || children === undefined || children.size === 0)
      )
        throw new ProjectionScopeError('Architecture placement has no expandable structure');
      if (inline && children !== undefined) {
        for (const [childId, support] of children) {
          members.add(childId);
          pending.push({ id: childId, support, parentNodeId: key });
        }
      }
      const primary = this.primary({ request, scopeId }, id, inline ? 'expanded' : 'leaf', [id]);
      const navigation: readonly NavigationAction[] =
        lens === 'capabilities'
          ? [
              id === root
                ? {
                    kind: 'open-focus',
                    anchorId: id,
                    lens: 'structure',
                    perspective,
                    detail: 'overview',
                  }
                : {
                    kind: 'open-focus',
                    anchorId: id,
                    lens: 'implementations',
                    perspective,
                    detail: 'detailed',
                  },
            ]
          : [
              ...this.navigation.actions(id, perspective),
              ...(children !== undefined && children.size > 0
                ? [{ kind: 'expand-inline', anchorId: id, lens: 'structure' } as const]
                : []),
            ];
      nodes.set(key, {
        ...primary,
        ...(!inline ? {} : { represented: this.set([id, ...(children?.keys() ?? [])]) }),
        ...(parentNodeId === undefined ? {} : { parentNodeId }),
        membershipSupportIds: support,
        navigation,
      });
    }
    if (expanded.size > 0) throw new ProjectionScopeError('Expansion is outside the visible scope');
    const common = this.common(request, scopeId, root, members);
    if (request.mode === 'membership')
      return this.fallback(common, root, [...membership.keys()], 'requested-membership');
    const edges: RelationEdge[] = [];
    for (const { id, kind, sourceId, targetId } of this.snapshot.associations) {
      if (kind !== 'DependsOn' && kind !== 'ExposesOperation' && kind !== 'ImplementedBy') continue;
      if (!members.has(sourceId) && !members.has(targetId)) continue;
      const { family } = registry.associations[kind];
      if (family !== 'dependency' && family !== 'capability' && family !== 'implementation') {
        throw new ProjectionScopeError('Unregistered direct relationship family');
      }
      const edge = {
        kind: 'relation',
        family,
        derivation: 'direct',
        sourceNodeId: this.place(scopeId, members, nodes, sourceId),
        targetNodeId: this.place(scopeId, members, nodes, targetId),
        contributions: [
          {
            sourceId,
            targetId,
            scopeRelation: this.relation(members, sourceId, targetId),
            modality: 'static-relation',
            witness: { kind: 'association', associationKind: kind, associationId: id },
            supportBases: this.bases(id),
            contextIds: [],
            qualifierIds: [],
          },
        ],
      } as const satisfies Omit<RelationEdge, 'id'>;
      edges.push({ ...edge, id: ProjectionKeys.relation(scopeId, edge) });
    }
    if (this.exceeds(request, members.size, nodes.size, edges.length))
      return this.fallback(common, root, [...members]);
    if (request.cursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    return {
      ...this.presentCoverage(common, members),
      kind: 'graph',
      nodes: this.sort(nodes.values()),
      edges: this.sort(edges),
      ports: [],
    };
  }

  private common(
    request: ProjectionRequest,
    scopeId: string,
    root: string,
    members: ReadonlySet<string>,
  ): SceneCommon {
    const rootRecord = this.record(root);
    const owner = 'ownerId' in rootRecord ? rootRecord.ownerId : undefined;
    const coverage = this.snapshot.coverage
      .filter((c) => members.has(c.subjectId) || c.subjectId === owner)
      .toSorted((a, b) =>
        this.compare(`${a.subjectId}:${a.analysis}`, `${b.subjectId}:${b.analysis}`),
      );
    return {
      schemaVersion: request.schemaVersion,
      request,
      scopeId,
      sceneId: ProjectionKeys.scene(scopeId, request),
      sourceStatus: this.sourceStatus,
      disclosures: [],
      scopeMembers: this.set(members),
      coverage,
    };
  }

  private primary(
    common: Pick<SceneCommon, 'request' | 'scopeId'>,
    id: string,
    mode: ProjectionPlacement['mode'],
    members: Iterable<string>,
  ): ProjectionPlacement {
    const record = this.record(id);
    const { projectionKind, variant, perspectives } = registry.recordKinds[record.kind];
    const perspective = common.request.scope.perspective;
    if (projectionKind === null || !perspectives.some((allowed) => allowed === perspective)) {
      throw new ProjectionScopeError(
        `Record kind ${record.kind} is ineligible for this perspective`,
      );
    }
    const roles = (this.roles.get(id) ?? []).toSorted(
      (a, b) => this.compare(a.roleIri, b.roleIri) || this.compare(a.claimId, b.claimId),
    );
    const disclosures: Disclosure[] = [];
    const gaps = this.gaps.get(id);
    if (gaps !== undefined)
      disclosures.push({ reason: 'analysis-gap', subjectId: id, related: this.set(gaps) });
    if (record.kind === 'CallSite' && record.applicableBindingIds.length === 0) {
      disclosures.push({
        reason: 'unresolved-target',
        subjectId: id,
        related: this.set([record.targetReferenceId]),
      });
    }
    const navigation: NavigationAction[] = [];
    if (common.request.mode === 'control-flow')
      navigation.push(...this.navigation.executionActions(record));
    if (mode === 'collapsed') {
      disclosures.push({ reason: 'opaque-interior', subjectId: id });
      navigation.push({
        kind: 'open-focus',
        anchorId: id,
        lens: 'behaviour',
        perspective,
        detail: 'detailed',
      });
    }
    const represented = this.set(members);
    return {
      id: ProjectionKeys.key('node', [common.scopeId, 'primary', id]),
      identity: 'primary',
      kind: projectionKind,
      recordKind: record.kind,
      variant,
      primaryId: id,
      ...this.label(record),
      mode,
      represented,
      endpointMembers: represented,
      contributingRecordIds: roles.map((role) => role.claimId),
      membershipSupportIds: [],
      facets: [],
      supportBases: this.bases(id),
      roles,
      navigation,
      disclosures,
    };
  }

  private place(
    scopeId: string,
    members: ReadonlySet<string>,
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
    id: string,
  ): string {
    return members.has(id)
      ? ProjectionKeys.key('node', [scopeId, 'primary', id])
      : this.alias(scopeId, id, 'outside-scope', nodes);
  }

  private alias(
    scopeId: string,
    id: string,
    reason: BoundaryNode['reason'],
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
  ): string {
    const nodeId = ProjectionKeys.key('node', [scopeId, 'alias', id, reason]);
    const record = this.record(id);
    nodes.set(nodeId, {
      id: nodeId,
      identity: 'alias',
      kind: 'BoundaryReference',
      variant: 'boundary-reference',
      canonicalId: id,
      recordKind: record.kind,
      label: this.label(record).label,
      reason,
      navigation: [],
      disclosures: [],
    });
    return nodeId;
  }

  private port(
    scopeId: string,
    members: ReadonlySet<string>,
    flow: Record_ControlFlowTransition,
    direction: Port['direction'],
    placement: ProjectionPlacement | undefined,
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
  ): Port {
    const endpointId = direction === 'out' ? flow.sourceId : flow.targetId;
    const boundary = members.has(endpointId) ? 'unrepresented-in-scope' : 'outside-scope';
    const nodeId = placement?.id ?? this.alias(scopeId, endpointId, boundary, nodes);
    const reason =
      placement === undefined ? boundary : placement.mode === 'leaf' ? 'visible' : 'collapsed';
    return {
      id: ProjectionKeys.key('port', [scopeId, nodeId, endpointId, direction, flow.id]),
      nodeId,
      endpointId,
      direction,
      reason,
      transitionId: flow.id,
    };
  }

  private fallback(
    common: SceneCommon,
    root: string,
    direct: readonly string[],
    reason: MemberListScene['reason'] = 'budget',
  ): MemberListScene {
    const lexical = direct
      .map((id) => this.record(id))
      .filter((rec) => rec.kind !== 'ControlPoint')
      .sort((a, b) => {
        const position = (r: SirRecord): number =>
          'placement' in r && r.placement?.kind === 'child' ? r.placement.sourceOrder : 0;
        return position(a) - position(b) || this.compare(a.id, b.id);
      });
    const executable =
      common.request.mode === 'control-flow' || this.record(root).kind === 'BehaviorGroup';
    const perspective = common.request.scope.perspective;
    const entries: MemberEntry[] = lexical.map((record) => ({
      recordId: record.id,
      recordKind: record.kind,
      ...this.label(record),
      navigation: executable
        ? [
            ...this.navigation.executionActions(record),
            ...(this.children.has(record.id)
              ? [
                  {
                    kind: 'open-focus',
                    anchorId: record.id,
                    lens: 'behaviour',
                    perspective,
                    detail: 'detailed',
                  } as const,
                ]
              : []),
          ]
        : this.navigation.actions(record.id, perspective),
    }));
    const page = this.paging.page(common.scopeId, common.request, entries);
    const presented = this.presentCoverage(
      common,
      new Set([root, ...page.entries.map(({ recordId }) => recordId)]),
    );
    return {
      ...presented,
      kind: 'member-list',
      reason,
      disclosures:
        reason === 'budget'
          ? [...presented.disclosures, { reason: 'budget-omission', subjectId: root }]
          : presented.disclosures,
      page,
    };
  }

  private presentCoverage(common: SceneCommon, visible: ReadonlySet<string>): SceneCommon {
    // Coverage in the pinned scene contract is a bounded presentation list.
    const limit = 256;
    const preferred =
      common.coverage.length > limit
        ? common.coverage.toSorted(
            (a, b) => Number(visible.has(b.subjectId)) - Number(visible.has(a.subjectId)),
          )
        : common.coverage;
    const coverage = preferred.slice(0, limit).map((entry) => {
      const { shown, omitted } = ProjectionPaging.coverageGaps(entry.gapIds);
      return { entry: { ...entry, gapIds: shown }, omitted };
    });
    const omitted = [
      ...preferred.slice(limit).map(({ subjectId }) => subjectId),
      ...coverage.flatMap(({ omitted }) => omitted),
    ];
    if (omitted.length === 0) return common;
    return {
      ...common,
      coverage: coverage.map(({ entry }) => entry),
      disclosures: [
        ...common.disclosures,
        {
          reason: 'view-filtered',
          related: this.set(omitted),
        },
      ],
    };
  }

  private record(id: string): SirRecord {
    const record = this.records.get(id);
    if (record === undefined) throw new ProjectionScopeError('The requested record is unavailable');
    return record;
  }

  private descendants(root: string): Set<string> {
    const queue = [root];
    const visited = new Set<string>();
    for (const id of queue) {
      if (visited.has(id)) continue;
      visited.add(id);
      for (const child of this.children.get(id) ?? []) queue.push(child);
    }
    return visited;
  }

  private exceeds(
    request: ProjectionRequest,
    primary: number,
    nodes: number,
    edges: number,
  ): boolean {
    const { maxPrimary, maxNodes, maxEdges } = request.budget;
    return primary > maxPrimary || nodes > maxNodes || edges > maxEdges;
  }

  private label(record: SirRecord): Pick<MemberEntry, 'label' | 'labelBasis'> {
    if (record.kind === 'WorkflowStep' && record.descriptiveName === undefined) {
      const participant = this.record(record.participantId);
      return this.label(participant);
    }
    return record.descriptiveName
      ? { label: record.descriptiveName, labelBasis: 'descriptive-name' }
      : { label: record.kind, labelBasis: 'registered-kind' };
  }

  private registerSupport(id: string, supports: readonly { readonly basis: SupportBasis }[]): void {
    const current = this.support.get(id) ?? new Set<SupportBasis>();
    for (const { basis } of supports) current.add(basis);
    this.support.set(id, current);
  }

  private bases(id: string): readonly SupportBasis[] {
    return [...(this.support.get(id) ?? [])].sort();
  }

  private relation(
    scope: ReadonlySet<string>,
    source: string,
    target: string,
  ): 'incoming' | 'outgoing' | 'internal' {
    if (!scope.has(source)) return 'incoming';
    return scope.has(target) ? 'internal' : 'outgoing';
  }

  private set(ids: Iterable<string>): RecordSet {
    const sorted = [...new Set(ids)].sort();
    // The pinned projection schema bounds inline sets to 256 records.
    if (sorted.length <= 256) return { kind: 'inline', ids: sorted };
    const digest = this.memberDigest(sorted);
    const handle = 'manifest:' + digest;
    this.manifests.set(handle, Object.freeze(sorted));
    return { kind: 'manifest', count: sorted.length, digest, handle };
  }

  private memberDigest(ids: readonly string[]): string {
    return CanonicalIdentity.sha256(CanonicalIdentity.serialize(ids, 'preserve'));
  }

  private sort<Item extends { readonly id: string }>(items: Iterable<Item>): Item[] {
    return [...items].sort((a, b) => this.compare(a.id, b.id));
  }

  private compare(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  private append<Value>(map: Map<string, Value[]>, key: string, value: Value): void {
    const collection = map.get(key) ?? [];
    collection.push(value);
    map.set(key, collection);
  }
}
