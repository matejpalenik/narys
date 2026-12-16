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
  RelationContribution,
  RelationEdge,
  RelationFamily,
  RouteStep,
  RoleAnnotation,
  SupportBasis,
} from '../contract/generated/model';
import pins from '../contract/generated/policy-pins.json';
import scopedPins from '../contract/scoped/generated/policy-pins.json';
import {
  scopedProjectionVersion,
  relationshipPreviewLimit,
  type ScopedDestination,
  type ScopedContributionEntry,
  type ScopedProjectionRequest,
  type ScopedRelationshipExtent,
} from '../contract/scoped/model';
import registry from '../mapping-registry.json';
import type { Context, Record_ControlFlowTransition, SirRecord } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { ProjectionKeys } from './projection-keys';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { ProjectionPaging, type ProjectionPagingContext } from './projection-paging';
import {
  type ArchitectureLens,
  ProjectionNavigation,
  ProjectionScopeError,
} from './projection-navigation';
import { type StructureFactSet, VerifiedStructureFacts } from './structural-projection-read';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import {
  WorkflowProjectionPremises,
  type WorkflowContextEligibility,
} from './workflow-projection-premises';
import { ProjectionHttpRelations } from './projection-http-relations';
import { InvocationPlacement } from './invocation-placement';
import { ProjectionSqlEffects } from './projection-sql-effects';
import { ProjectionBackendWrites } from './projection-backend-writes';
import { ProjectionBackendPaths } from './projection-backend-paths';
import { ProjectionAuthorization } from './projection-authorization';
import { ProjectionEventBindings } from './projection-event-bindings';
import { ProjectionComponentUses } from './projection-component-uses';

export { ProjectionScopeError } from './projection-navigation';
export { ProjectionContextError } from './projection-context';
export {
  ArchitectureOverview,
  type OverviewQuery,
  type OverviewPage,
  type OverviewEntry,
  type OverviewScope,
} from './architecture-overview';
export { DirectCallers, type DirectCallerQuery, type DirectCallerResult } from './direct-callers';
export { SqlAccess, type SqlAccessQuery, type SqlAccessResult } from './sql-access';
export {
  ControlStructure,
  type ControlStructureQuery,
  type ControlStructureResult,
  type ControlCounts,
} from './control-structure';
export { InlineBranches, type InlineBranchLink } from './inline-branches';
export { SemanticNodeLabels } from './semantic-node-labels';
export {
  BranchNavigation,
  type BranchNavigationQuery,
  type BranchNavigationResult,
} from './branch-navigation';
export {
  WorkflowAccess,
  type WorkflowAccessQuery,
  type WorkflowAccessResult,
} from './workflow-access';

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

type EngineRequest = (ProjectionRequest | ScopedProjectionRequest) & { readonly cursor?: string };
type RequestBinding<Request extends EngineRequest> = {
  readonly request: Request;
  readonly schemaVersion: Request['schemaVersion'];
  readonly destinations?: readonly ScopedDestination[];
};
type GraphCandidate<Request extends EngineRequest> = Omit<
  GraphScene,
  'nodes' | 'request' | 'schemaVersion'
> &
  RequestBinding<Request> & {
    readonly nodes: readonly (BoundaryNode | ProjectionPlacement)[];
    readonly relationshipExtents?: readonly ScopedRelationshipExtent[];
  };
type MemberCandidate<Request extends EngineRequest> = Omit<
  MemberListScene,
  'request' | 'schemaVersion'
> &
  RequestBinding<Request>;
type EngineScene<Request extends EngineRequest> =
  GraphCandidate<Request> | MemberCandidate<Request>;
type SceneCommon<Request extends EngineRequest> = Omit<
  GraphCandidate<Request>,
  'nodes' | 'ports' | 'edges' | 'kind' | 'flowInventory'
>;

/** An immutable inventory already checked against the snapshot's authorized Git revision. */
export interface ProjectionInventory {
  readonly id: string;
  readonly trackedPaths: ReadonlySet<string>;
}

/** Derives scenes from a revision-pinned set of SIR records and assertion supports. */
export class SirProjection {
  readonly #snapshot: StructureFactSet &
    Pick<ReadableSirSnapshot, 'snapshotId' | 'sourceRevisionId'>;
  readonly #scoped: VerifiedStructureFacts | undefined;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #children: Map<string, string[]> = new Map<string, string[]>();
  readonly #roles: Map<string, RoleAnnotation[]> = new Map<string, RoleAnnotation[]>();
  readonly #gaps: Map<string, string[]> = new Map<string, string[]>();
  readonly #support: Map<string, Set<SupportBasis>> = new Map<string, Set<SupportBasis>>();
  readonly #supportContexts: Map<string, Set<string>> = new Map<string, Set<string>>();
  #relationKnowledge: RelationshipKnowledge | undefined;
  readonly #unsupportedContext: boolean;
  readonly #contextExclusions: ReadonlySet<string> | undefined;
  readonly #contextFacts: StructureFactSet | undefined;
  readonly #workflowPremises: WorkflowProjectionPremises | undefined;
  readonly #workflowDefinitions: readonly string[];
  readonly #contexts: readonly Context[];
  readonly #unprovedFlow: Set<string> = new Set<string>();
  readonly #excludedDeclarations: ReadonlySet<string> | undefined;
  readonly #navigation: ProjectionNavigation;
  readonly #paging: ProjectionPaging;
  readonly #manifests: Map<string, readonly string[]> = new Map<string, readonly string[]>();
  readonly #interactionGroups: Map<string, readonly ScopedContributionEntry[]> = new Map<
    string,
    readonly ScopedContributionEntry[]
  >();
  readonly #sourceStatus: GraphScene['sourceStatus'];
  readonly #inventory: ProjectionInventory | undefined;
  readonly #scopedRequest: ScopedProjectionRequest | undefined;
  readonly #scopedCursor: string | undefined;

  public constructor(
    input: ReadableSirSnapshot | VerifiedStructureFacts,
    sourceStatus: GraphScene['sourceStatus'],
    paging?: ProjectionPagingContext,
    inventory?: ProjectionInventory,
    scopedRequest?: ScopedProjectionRequest,
    scopedCursor?: string,
  ) {
    this.#sourceStatus = sourceStatus;
    this.#inventory = inventory;
    this.#scopedRequest = scopedRequest;
    this.#scopedCursor = scopedCursor;

    this.#scoped = input instanceof VerifiedStructureFacts ? input : undefined;
    const complete =
      input instanceof VerifiedStructureFacts ? { ...input.snapshot, ...input.facts } : input;
    const eligible =
      scopedRequest === undefined
        ? undefined
        : ProjectionContextPolicy.resolve(scopedRequest.scope.context, input.contexts).knowledge(
            complete,
          );
    this.#snapshot = eligible === undefined ? complete : { ...complete, ...eligible.facts };
    this.#contextExclusions = eligible?.withheld;
    this.#excludedDeclarations = ProjectionBackendPaths.excludedDeclarations(
      complete.records,
      eligible?.excludedRecords,
    );
    this.#contextFacts =
      eligible !== undefined && (eligible.withheld.size > 0 || eligible.excludedRecords.size > 0)
        ? complete
        : undefined;
    this.#workflowPremises =
      scopedRequest?.scope.lens === 'workflow'
        ? new WorkflowProjectionPremises(complete)
        : undefined;
    this.#contexts = input.contexts;
    if (eligible !== undefined && eligible.excludedRecords.size > 0) {
      const excluded = eligible.excludedRecords;
      for (const record of complete.records) {
        if (excluded.has(record.id)) {
          if (record.kind === RecordKinds.ControlPoint) this.#unprovedFlow.add(record.regionId);
          if ('placement' in record && record.placement?.kind === 'child')
            this.#unprovedFlow.add(record.placement.parentId);
        }
        if (
          record.kind === RecordKinds.ControlFlowTransition &&
          (excluded.has(record.id) ||
            excluded.has(record.sourceId) ||
            excluded.has(record.targetId) ||
            (record.guardId !== undefined && excluded.has(record.guardId)) ||
            (record.cleanup !== undefined && excluded.has(record.cleanup.boundaryId)))
        ) {
          this.#unprovedFlow.add(record.sourceId);
          this.#unprovedFlow.add(record.targetId);
        }
      }
    }
    const snapshot = this.#snapshot;
    this.#paging = new ProjectionPaging(paging);
    this.#records = new Map(snapshot.records.map((record) => [record.id, record]));
    this.#workflowDefinitions =
      scopedRequest !== undefined &&
      complete.records.some(({ kind }) => kind === RecordKinds.System)
        ? WorkflowProjectionPremises.definitions(
            eligible?.excludedRecords.size
              ? new Map(complete.records.map((record) => [record.id, record]))
              : this.#records,
            snapshot.sourceRevisionId,
          )
        : [];
    this.#navigation = new ProjectionNavigation(
      snapshot,
      this.#records,
      eligible !== undefined,
      this.#workflowDefinitions.length > 0,
    );
    let unsupportedContext =
      !(input instanceof VerifiedStructureFacts) &&
      input.contexts.some(({ kind }) => kind !== 'application-resolution');
    for (const record of snapshot.records) {
      if (record.contextId !== undefined && !this.#qualifiedInWorkflow(record))
        unsupportedContext = true;
      if ('placement' in record && record.placement?.kind === 'child')
        this.#append(this.#children, record.placement.parentId, record.id);
      if (record.kind === RecordKinds.ControlPoint)
        this.#append(this.#children, record.regionId, record.id);
      if (record.kind === RecordKinds.AnalysisGap)
        this.#append(this.#gaps, record.subjectId, record.id);
      if (record.kind === RecordKinds.SemanticRoleClaim) {
        this.#append(this.#roles, record.subjectId, {
          claimId: record.id,
          roleIri: record.roleIri,
          basis: record.basis,
        });
      }
    }
    for (const fact of snapshot.provenance.facts) {
      if (
        fact.supports.some(({ contextId }) => contextId !== undefined) &&
        !this.#qualifiedInWorkflow(this.#records.get(fact.subjectId))
      )
        unsupportedContext = true;
      this.#registerSupport(fact.subjectId, fact.supports);
    }
    for (const relation of snapshot.provenance.associations) {
      if (relation.supports.some(({ contextId }) => contextId !== undefined))
        unsupportedContext = true;
      this.#registerSupport(relation.associationId, relation.supports);
    }
    this.#unsupportedContext = unsupportedContext;
  }

  /** Uses the existing structural materializer with facts proved for the exact request. */
  public static forStructure(
    facts: VerifiedStructureFacts,
    sourceStatus: GraphScene['sourceStatus'],
    paging?: ProjectionPagingContext,
  ): SirProjection {
    return new SirProjection(facts, sourceStatus, paging);
  }

  /** Uses the same engine for one resolved context and versioned request. */
  public static forScopedRequest(
    snapshot: ReadableSirSnapshot | VerifiedStructureFacts,
    request: ScopedProjectionRequest,
    sourceStatus: GraphScene['sourceStatus'],
    paging?: ProjectionPagingContext,
    inventory?: ProjectionInventory,
    cursor?: string,
  ): SirProjection {
    return new SirProjection(
      snapshot,
      sourceStatus,
      paging,
      inventory,
      structuredClone(request),
      cursor,
    );
  }

  /** Builds an exact control-flow or capability scene. The transport boundary validates mapped variants. */
  public scene<Request extends EngineRequest>(request: Request): EngineScene<Request> {
    this.#manifests.clear();
    this.#interactionGroups.clear();
    const scoped = request.schemaVersion === scopedProjectionVersion;
    if (this.#scoped !== undefined && !this.#scoped.accepts(request))
      throw new ProjectionScopeError('Projection request does not match the verified scope');
    if (
      scoped !== (this.#scopedRequest !== undefined) ||
      (scoped &&
        (request.continuation !== undefined ||
          CanonicalIdentity.serialize(request, 'preserve') !==
            CanonicalIdentity.serialize(this.#scopedRequest, 'preserve')))
    )
      throw new ProjectionScopeError('Projection request does not match its resolved context');
    const { scope } = request;
    const policy = scoped ? scopedPins : pins;
    if (
      request.schemaVersion !== policy.version ||
      scope.policyVersion !== policy.version ||
      scope.policyDigest !== policy.policyDigest ||
      scope.snapshotId !== this.#snapshot.snapshotId ||
      request.budget.maxPrimary > request.budget.maxNodes
    )
      throw new ProjectionScopeError('Incompatible projection request');
    if (!scoped && (scope.context.kind !== 'contextless' || this.#unsupportedContext)) {
      throw new ProjectionScopeError('The selected analysis context is unavailable');
    }
    if (scope.anchor.kind === 'workspace-index')
      return this.#workspaceIndex(request, scope.anchor.inventoryId);
    const rootId = scope.anchor.recordId;
    if (
      scoped &&
      scope.lens === 'workflow' &&
      !this.#records.has(rootId) &&
      this.#contextFacts?.records.some(({ id }) => id === rootId)
    )
      throw new ProjectionContextError('unsupported-context');
    const root = this.#record(rootId);
    this.#navigation.verifyRoute(scope.route, root.id);
    const scopeId = ProjectionKeys.scope(scope);
    if (
      scope.lens === 'workflow' &&
      scope.perspective === 'workflow' &&
      (request.mode === 'architecture' || request.mode === 'membership')
    ) {
      if (root.kind !== RecordKinds.System && root.kind !== RecordKinds.WorkflowDefinition)
        throw new ProjectionScopeError('Workflow navigation requires a system or workflow anchor');
      return this.#workflow(request, scopeId, root.id);
    }
    if (scope.lens === 'referenced-target') {
      if (scope.route.at(-1)?.kind !== 'referenced-target')
        throw new ProjectionScopeError('Reference navigation requires a witnessed target');
      if (request.mode === 'control-flow' && root.kind === RecordKinds.Callable)
        return this.#flow(request, scopeId, this.#navigation.body(root.id));
      if (request.mode === 'control-flow' && 'placement' in root && root.placement !== undefined)
        return this.#flow(request, scopeId, root.id);
      if (request.mode === 'membership' && root.kind === RecordKinds.BehaviorGroup) {
        return this.#fallback(
          this.#common(request, scopeId, root.id, new Set(root.memberIds)),
          root.id,
          root.memberIds,
          'requested-membership',
        );
      }
      if (request.mode === 'architecture' || request.mode === 'membership')
        return this.#architecture(
          request,
          scopeId,
          root.id,
          root.kind === RecordKinds.Operation ? 'implementations' : 'structure',
        );
    }
    if (request.mode === 'control-flow' && scope.lens === 'body')
      return this.#flow(request, scopeId, this.#navigation.body(root.id));
    if (
      request.mode === 'control-flow' &&
      scope.lens === 'behaviour' &&
      'placement' in root &&
      root.placement !== undefined
    ) {
      return this.#flow(request, scopeId, root.id);
    }
    if (
      (request.mode === 'architecture' || request.mode === 'membership') &&
      (scope.lens === 'capabilities' ||
        scope.lens === 'structure' ||
        scope.lens === 'implementations')
    ) {
      if (scope.lens === 'implementations' && root.kind !== RecordKinds.Operation)
        throw new ProjectionScopeError('Implementation navigation requires an operation anchor');
      return this.#architecture(request, scopeId, root.id, scope.lens);
    }
    if (
      request.mode === 'membership' &&
      scope.lens === 'summary' &&
      root.kind === RecordKinds.BehaviorGroup
    ) {
      if (request.expandedNodeIds.length !== 0)
        throw new ProjectionScopeError('This scope is a membership list');
      const members = new Set<string>(root.memberIds);
      return this.#fallback(
        this.#common(request, scopeId, root.id, members),
        root.id,
        root.memberIds,
        'requested-membership',
      );
    }
    throw new ProjectionScopeError('The selected projection lens is unavailable');
  }

  /** Returns the complete ordered interactions of a relationship in this materialized graph. */
  public contributions(edgeId: string): readonly ScopedContributionEntry[] | undefined {
    return this.#interactionGroups.get(edgeId);
  }

  #qualifiedInWorkflow(record: SirRecord | undefined): boolean {
    return (
      record?.kind === RecordKinds.TargetBinding || record?.kind === RecordKinds.WorkflowTransition
    );
  }

  #workflow<Request extends EngineRequest>(
    request: Request,
    scopeId: string,
    root: string,
  ): EngineScene<Request> {
    if (request.expandedNodeIds.length > 0)
      throw new ProjectionScopeError(
        'Workflow steps open their canonical participation by reference',
      );
    const scoped = request.schemaVersion === scopedProjectionVersion;
    const rootKind = this.#record(root).kind;
    const witnesses = new Map<string, readonly string[]>();
    if (rootKind === RecordKinds.WorkflowDefinition && this.#workflowPremises !== undefined) {
      const required = this.#workflowPremises.required(root);
      if (required === undefined)
        throw new ProjectionScopeError('Workflow has unavailable canonical premises');
      const associations = new Set<string>(this.#snapshot.associations.map(({ id }) => id));
      const available = (id: string) => this.#records.has(id) || associations.has(id);
      for (const id of required) {
        if (!available(id)) throw new ProjectionContextError('unsupported-context');
        const transition = this.#records.get(id);
        if (transition?.kind !== RecordKinds.WorkflowTransition) continue;
        const support = this.#workflowPremises.transition(transition, available);
        if (support === undefined) throw new ProjectionContextError('unsupported-context');
        witnesses.set(transition.id, support);
      }
    }
    const membership = this.#navigation.workflowMembers(root);
    const contexts = new Map<string, WorkflowContextEligibility>();
    let hiddenDefinitions = false;
    if (rootKind === RecordKinds.System && this.#workflowPremises !== undefined) {
      const routeWitnesses = [
        root,
        ...request.scope.route.flatMap(({ fromId, toId, supportIds }) => [
          fromId,
          toId,
          ...supportIds,
        ]),
      ];
      for (const { id } of membership)
        contexts.set(id, this.#workflowPremises.eligibility(id, this.#contexts, routeWitnesses));
      const visible = new Set<string>(membership.map(({ id }) => id));
      const alternatives = new Set<string>();
      for (const id of this.#workflowDefinitions) {
        if (visible.has(id)) continue;
        hiddenDefinitions = true;
        const eligibility = this.#workflowPremises.eligibility(id, this.#contexts, routeWitnesses);
        if (eligibility.kind === 'qualified')
          for (const contextId of eligibility.ids) alternatives.add(contextId);
      }
      if (alternatives.size > 0)
        contexts.set(root, { kind: 'qualified', ids: [...alternatives].sort() });
    }
    const members = new Set([root, ...membership.map(({ id }) => id)]);
    const common = this.#common(request, scopeId, root, members);
    const gaps = this.#gaps.get(this.#snapshot.sourceRevisionId);
    const unavailable = [...contexts].flatMap(([id, choice]) =>
      choice.kind === 'unavailable' ? [id] : [],
    );
    const coverage = {
      ...common,
      disclosures: [
        ...common.disclosures,
        ...(gaps === undefined
          ? []
          : [
              {
                reason: 'analysis-gap',
                subjectId: this.#snapshot.sourceRevisionId,
                related: this.#set(gaps),
              } as const,
            ]),
        ...(unavailable.length === 0
          ? []
          : [
              {
                reason: 'context-excluded',
                related: this.#set(unavailable),
              } as const,
            ]),
        ...(hiddenDefinitions ? [{ reason: 'context-excluded', subjectId: root } as const] : []),
      ],
    };
    const route = (id: string) => {
      if (id === root) return request.scope.route;
      const step = this.#navigation.step('workflow', root, id);
      return step === undefined ? undefined : [...request.scope.route, step];
    };
    const memberIds = [...(contexts.has(root) ? [root] : []), ...membership.map(({ id }) => id)];
    const fallback = (reason?: 'requested-membership') =>
      this.#withDestinations(
        this.#fallback(coverage, root, memberIds, reason),
        new Map(memberIds.map((id) => [id, route(id)])),
        contexts,
      );
    if (request.mode === 'membership') return fallback('requested-membership');
    const nodes = [
      this.#primary(common, root, 'leaf', [root]),
      ...membership.map((member) => ({
        ...this.#primary(common, member.id, 'leaf', [member.id]),
        membershipSupportIds: [member.id],
        navigation:
          member.kind === RecordKinds.WorkflowDefinition
            ? [
                {
                  kind: 'open-focus',
                  anchorId: member.id,
                  lens: 'workflow',
                  perspective: 'workflow',
                  detail: 'overview',
                } as const,
              ]
            : this.#navigation.referenceActions(member),
      })),
    ];
    const placements = new Map(nodes.map((node) => [node.primaryId, node.id]));
    const edges: RelationEdge[] = [];
    for (const transition of this.#snapshot.records) {
      if (transition.kind !== RecordKinds.WorkflowTransition || transition.workflowId !== root)
        continue;
      if (scoped && transition.conditionEvidenceIds.length > 128) return fallback();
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
              recordKind: RecordKinds.WorkflowTransition,
              recordId: transition.id,
              orderedWitness: [
                transition.witnessId,
                ...(transition.invocationId === undefined ? [] : [transition.invocationId]),
              ],
            },
            supportBases: this.#bases(transition.id),
            contextIds: WorkflowProjectionPremises.contextIds(
              transition,
              scoped
                ? { records: this.#records, contexts: (id) => this.#contextsFor(id) }
                : undefined,
              witnesses.get(transition.id),
            ),
            qualifierIds: transition.conditionEvidenceIds,
          },
        ],
      } as const satisfies Omit<RelationEdge, 'id'>;
      edges.push({ ...edge, id: ProjectionKeys.relation(scopeId, edge) });
    }
    if (this.#exceeds(request, members.size, nodes.length, edges.length)) return fallback();
    if (request.cursor !== undefined || this.#scopedCursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    return this.#withDestinations(
      {
        ...this.#presentCoverage(coverage, members),
        kind: 'graph',
        nodes: this.#sort(nodes),
        edges: this.#sort(edges),
        ports: [],
      },
      new Map(nodes.map(({ id, primaryId }) => [id, route(primaryId)])),
      contexts,
    );
  }

  #workspaceIndex<Request extends EngineRequest>(
    request: Request,
    inventoryId: string,
  ): MemberCandidate<Request> {
    const inventory = this.#inventory;
    if (
      inventory?.id !== inventoryId ||
      request.scope.lens !== 'workspace-index' ||
      request.mode !== 'membership' ||
      request.scope.route.length !== 0 ||
      request.expandedNodeIds.length !== 0
    )
      throw new ProjectionScopeError('The workspace inventory selection is unavailable');
    const members = new Set<string>();
    for (const record of this.#records.values()) {
      if (record.kind !== RecordKinds.SourceModule) continue;
      if (
        !registry.recordKinds.SourceModule.perspectives.some((p) => p === request.scope.perspective)
      )
        continue;
      if (
        record.evidenceIds.some((id) => {
          const span = this.#records.get(id);
          return (
            span?.kind === RecordKinds.SourceSpan &&
            span.revisionId === this.#snapshot.sourceRevisionId &&
            inventory.trackedPaths.has(span.path)
          );
        })
      )
        members.add(record.id);
    }
    const root = this.#snapshot.sourceRevisionId;
    const scope = this.#common(request, ProjectionKeys.scope(request.scope), root, members);
    const view = this.#fallback(scope, root, [...members], 'requested-membership');
    if (request.schemaVersion !== scopedProjectionVersion) return view;
    const entries = view.page.entries.map((entry) => ({
      ...entry,
      navigation: [
        {
          kind: 'open-focus',
          anchorId: entry.recordId,
          lens: 'structure',
          perspective: request.scope.perspective,
          detail: 'overview',
        } as const,
      ],
    }));
    return this.#withDestinations(
      { ...view, page: { ...view.page, entries } },
      new Map(entries.map(({ recordId }) => [recordId, []])),
    );
  }

  /** Resolves a member set issued by the most recently reconstructed scene. */
  public members(set: RecordSet): readonly string[] {
    if (set.kind === 'inline') return set.ids;
    const ids = this.#manifests.get(set.handle);
    if (ids === undefined || ids.length !== set.count || this.#memberDigest(ids) !== set.digest)
      throw new ProjectionScopeError('Member manifest does not belong to this scene');
    return ids;
  }

  #flow<Request extends EngineRequest>(
    request: Request,
    scopeId: string,
    root: string,
  ): EngineScene<Request> {
    const members = this.#descendants(root);
    if ([...members].some((id) => this.#unprovedFlow.has(id)))
      throw new ProjectionContextError('unsupported-context');
    const common = this.#common(request, scopeId, root, members);
    const direct = this.#children.get(root) ?? [];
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
      const children = this.#children.get(id) ?? [];
      const expanded = requested.delete(placementId);
      if (expanded && (!expansionEnabled || children.length === 0))
        throw new ProjectionScopeError('Projection placement has no expandable interior');
      const collapsed =
        !expanded &&
        ((request.detail === 'overview' && parentNodeId === undefined) ||
          (expansionEnabled && children.length > 0));
      const represented = expanded || collapsed ? this.#descendants(id) : new Set([id]);
      const projected = this.#primary(
        common,
        id,
        expanded ? 'expanded' : collapsed ? 'collapsed' : 'leaf',
        represented,
      );
      const placement: ProjectionPlacement = {
        ...projected,
        ...(parentNodeId === undefined ? {} : { parentNodeId }),
        ...(expanded ? { endpointMembers: this.#set([id]) } : {}),
        ...(children.length > 0 &&
        expansionEnabled &&
        (request.scope.lens === 'body' ||
          request.scope.lens === 'referenced-target' ||
          (request.schemaVersion === scopedProjectionVersion && request.scope.lens === 'behaviour'))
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
    for (const record of this.#records.values()) {
      if (
        record.kind !== RecordKinds.ControlFlowTransition ||
        (!members.has(record.sourceId) && !members.has(record.targetId))
      )
        continue;
      incident.push(record.id);
      const start = owner.get(record.sourceId);
      if (start?.mode === 'collapsed' && owner.get(record.targetId) === start) {
        hidden.push(record.id);
        continue;
      }
      const from = this.#port(scopeId, members, record, 'out', start, nodes);
      const to = this.#port(scopeId, members, record, 'in', owner.get(record.targetId), nodes);
      ports.push(from, to);
      const { id, ownerId, transitionKind, guardId, caseExpression, cleanup, contextId } = record;
      edges.push({
        kind: 'control-flow',
        id: ProjectionKeys.key('edge', [scopeId, 'flow', id, from.id, to.id]),
        derivation: 'direct',
        scopeRelation: this.#relation(members, record.sourceId, record.targetId),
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
        supportBases: this.#bases(id),
      });
    }
    const inventory = {
      incident: this.#set(incident),
      internalReachability: 'not-projected' as const,
    };
    if (this.#exceeds(request, pending.length, nodes.size, edges.length)) {
      const fallback = {
        ...this.#fallback(common, root, direct),
        flowInventory: {
          ...inventory,
          hiddenInternal: this.#set([]),
          omitted: this.#set(incident),
        },
      };
      return this.#withDestinations(
        fallback,
        new Map(
          fallback.page.entries.map(({ recordId }) => [
            recordId,
            this.#flowRoute(request, root, recordId),
          ]),
        ),
      );
    }
    if (request.cursor !== undefined || this.#scopedCursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    const graph = {
      ...this.#presentCoverage(
        common,
        new Set(
          [...nodes.values()].flatMap((node) =>
            node.identity === 'primary' ? [node.primaryId] : [],
          ),
        ),
      ),
      kind: 'graph' as const,
      nodes: this.#sort(nodes.values()),
      ports: this.#sort(ports),
      edges: this.#sort(edges),
      flowInventory: { ...inventory, hiddenInternal: this.#set(hidden), omitted: this.#set([]) },
    };
    return this.#withDestinations(
      graph,
      new Map(
        graph.nodes.flatMap((node) =>
          node.identity === 'primary' && node.navigation.length > 0
            ? [[node.id, this.#flowRoute(request, root, node.primaryId)]]
            : [],
        ),
      ),
    );
  }

  #architecture<Request extends EngineRequest>(
    request: Request,
    scopeId: string,
    root: string,
    lens: ArchitectureLens,
  ): EngineScene<Request> {
    const { perspective } = request.scope;
    const scoped = request.schemaVersion === scopedProjectionVersion;
    const membership = this.#navigation.membership(root, lens, perspective);
    const members = new Set([root, ...membership.keys()]);
    const nodes = new Map<string, BoundaryNode | ProjectionPlacement>();
    const expanded = new Set(request.expandedNodeIds);
    const routes = new Map<string, readonly RouteStep[]>();
    const owners = new Map<string, string[]>();
    const pending: {
      id: string;
      support: readonly string[];
      route: readonly RouteStep[];
      parentNodeId?: string;
    }[] = [
      { id: root, support: [], route: [] },
      ...[...membership].map(([id, support]) => ({
        id,
        support,
        route: [{ kind: lens, fromId: root, toId: id, supportIds: support }],
      })),
    ];
    // The focus anchor is contextual. Its direct members are already visible.
    for (const { id, support, route, parentNodeId } of pending) {
      const key = scoped
        ? ProjectionKeys.placement(scopeId, id, route)
        : ProjectionKeys.key('node', [scopeId, 'primary', id]);
      if (nodes.has(key))
        throw new ProjectionScopeError(
          'Overlapping architecture placements require separate routes',
        );
      const inline = expanded.delete(key);
      const children =
        lens === 'structure' && id !== root
          ? this.#navigation.membership(id, 'structure', perspective)
          : undefined;
      if (
        inline &&
        (request.mode === 'membership' || children === undefined || children.size === 0)
      )
        throw new ProjectionScopeError('Architecture placement has no expandable structure');
      if (inline && children !== undefined) {
        for (const [childId, support] of children) {
          if (scoped && (childId === id || route.some(({ fromId }) => fromId === childId)))
            throw new ProjectionScopeError('Projection placement cycles through containment');
          members.add(childId);
          pending.push({
            id: childId,
            support,
            parentNodeId: key,
            route: [
              ...route,
              { kind: 'structure', fromId: id, toId: childId, supportIds: support },
            ],
          });
        }
      }
      const primary = this.#primary({ request, scopeId }, id, inline ? 'expanded' : 'leaf', [id]);
      const navigation: readonly NavigationAction[] =
        lens === 'capabilities' && !scoped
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
              ...this.#navigation.actions(id, perspective),
              ...(children !== undefined && children.size > 0
                ? [{ kind: 'expand-inline', anchorId: id, lens: 'structure' } as const]
                : []),
            ];
      nodes.set(key, {
        ...primary,
        id: key,
        ...(!inline ? {} : { represented: this.#set([id, ...(children?.keys() ?? [])]) }),
        ...(parentNodeId === undefined ? {} : { parentNodeId }),
        membershipSupportIds: support,
        navigation,
      });
      if (scoped) {
        routes.set(key, [...request.scope.route, ...route]);
        this.#append(owners, id, key);
      }
    }
    if (expanded.size > 0) throw new ProjectionScopeError('Expansion is outside the visible scope');
    let common = this.#common(request, scopeId, root, members);
    if (request.mode === 'membership') {
      const scene = this.#fallback(common, root, [...membership.keys()], 'requested-membership');
      return this.#withDestinations(scene, this.#memberRoutes(owners, routes));
    }
    const edges: RelationEdge[] = [];
    for (const association of this.#snapshot.associations) {
      const { id, kind, sourceId, targetId } = association;
      const work = scoped && ProjectionRelations.isWorkImplementation(kind);
      if (!work && !ProjectionNavigation.isDirectRelationship(kind)) continue;
      if (!members.has(sourceId) && !members.has(targetId)) continue;
      const { family } = registry.associations[kind];
      if (family !== 'dependency' && family !== 'capability' && family !== 'implementation') {
        throw new ProjectionScopeError('Unregistered direct relationship family');
      }
      const direction = (source: string, target: string) => this.#relation(members, source, target);
      const contribution = work
        ? ProjectionRelations.workImplementation(
            association,
            this.#relationshipKnowledge(),
            direction,
          )
        : ({
            sourceId,
            targetId,
            scopeRelation: direction(sourceId, targetId),
            modality: 'static-relation',
            witness: { kind: 'association', associationKind: kind, associationId: id },
            supportBases: this.#bases(id),
            contextIds: this.#contextsFor(id),
            qualifierIds: [],
          } as const satisfies RelationContribution);
      if (contribution === undefined) continue;
      const edge = {
        kind: 'relation',
        family,
        derivation: 'direct',
        sourceNodeId: this.#place(scopeId, members, nodes, sourceId, scoped ? owners : undefined),
        targetNodeId: this.#place(scopeId, members, nodes, targetId, scoped ? owners : undefined),
        contributions: [contribution],
      } as const satisfies Omit<RelationEdge, 'id'>;
      edges.push({ ...edge, id: ProjectionKeys.relation(scopeId, edge) });
    }
    let witnessLimit = false;
    if (scoped) {
      const { relationships, receivers, unseen, oversizedWitness } = this.#witnessedRelationships(
        scopeId,
        members,
        owners,
        nodes,
        InvocationPlacement.supports(request.scope),
        perspective === 'data',
      );
      witnessLimit = oversizedWitness;
      edges.push(...relationships);
      common = {
        ...common,
        coverage: [
          ...common.coverage,
          ...this.#snapshot.coverage.filter(({ subjectId }) => receivers.has(subjectId)),
        ].sort(ProjectionPaging.compareCoverage),
        disclosures: [
          ...new Map(
            [...common.disclosures, ...unseen].map((entry) => [
              CanonicalIdentity.serialize(entry),
              entry,
            ]),
          ).values(),
        ],
      };
    }
    if (
      witnessLimit ||
      this.#exceeds(request, scoped ? pending.length : members.size, nodes.size, edges.length)
    ) {
      this.#interactionGroups.clear();
      return this.#withDestinations(
        this.#fallback(common, root, [...members]),
        this.#memberRoutes(owners, routes),
      );
    }
    if (request.cursor !== undefined || this.#scopedCursor !== undefined)
      throw new ProjectionScopeError('A graph does not accept a member-list cursor');
    const relationshipExtents = [...this.#interactionGroups]
      .flatMap(([edgeId, entries]) =>
        entries.length > relationshipPreviewLimit ? [{ edgeId, totalKnown: entries.length }] : [],
      )
      .toSorted((a, b) => this.#compare(a.edgeId, b.edgeId));
    return this.#withDestinations(
      {
        ...this.#presentCoverage(common, members),
        kind: 'graph',
        nodes: this.#sort(nodes.values()),
        edges: this.#sort(edges),
        ports: [],
        ...(relationshipExtents.length === 0 ? {} : { relationshipExtents }),
      },
      routes,
    );
  }

  #witnessedRelationships(
    scopeId: string,
    members: ReadonlySet<string>,
    owners: ReadonlyMap<string, readonly string[]>,
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
    rollUpInvocations: boolean,
    includeSql: boolean,
  ): {
    readonly relationships: readonly RelationEdge[];
    readonly receivers: ReadonlySet<string>;
    readonly unseen: readonly Disclosure[];
    readonly oversizedWitness: boolean;
  } {
    const groups = new Map<
      string,
      {
        family: RelationFamily;
        sourceNodeId: string;
        targetNodeId: string;
        contributions: RelationContribution[];
        rolledUp: boolean;
      }
    >();
    const knowledge = this.#relationshipKnowledge();
    const relation = (source: string, target: string) => this.#relation(members, source, target);
    let oversizedWitness = false;
    const retainSubjects = (owner: string, subjects: readonly string[]) => {
      for (const id of owners.get(owner) ?? []) {
        const node = nodes.get(id);
        if (node?.identity !== 'primary') continue;
        const contributingRecordIds = [
          ...new Set([...node.contributingRecordIds, ...subjects]),
        ].sort();
        if (contributingRecordIds.length > 128) oversizedWitness = true;
        else nodes.set(id, { ...node, contributingRecordIds });
      }
    };
    const contribute = (
      family: RelationFamily,
      owner: string,
      contribution: RelationContribution,
      targetOwner = contribution.targetId,
      qualification?: string,
      rolledUp = false,
    ) => {
      const { modality, contextIds, qualifierIds, scopeRelation, witness } = contribution;
      if (
        qualifierIds.length > 128 ||
        (witness.kind === 'qualified' && witness.orderedWitness.length > 128) ||
        (witness.kind === 'binding' && witness.bindingIds.length > 128)
      ) {
        oversizedWitness = true;
        return;
      }
      const sourceNodeId = this.#place(scopeId, members, nodes, owner, owners);
      const targetNodeId = this.#place(scopeId, members, nodes, targetOwner, owners);
      const recipe = witness.kind === 'qualified' ? witness.recordKind : witness.kind;
      const key = CanonicalIdentity.serialize(
        [
          family,
          recipe,
          sourceNodeId,
          targetNodeId,
          modality,
          contextIds,
          qualifierIds,
          scopeRelation,
          qualification ?? '',
        ],
        'preserve',
      );
      const group = groups.get(key) ?? {
        family,
        sourceNodeId,
        targetNodeId,
        contributions: [],
        rolledUp: false,
      };
      group.contributions.push(contribution);
      group.rolledUp ||= rolledUp;
      groups.set(key, group);
    };
    const receivers = new Set<string>();
    const unresolved = new Set<string>();
    const resolvedModules = new Set<string>();
    const hiddenInvocations = new Set<string>();
    const invocationPlacement = rollUpInvocations
      ? new InvocationPlacement(members, this.#records, this.#snapshot.associations)
      : undefined;
    let requests: ProjectionHttpRelations | undefined;
    let authorization: ProjectionAuthorization | undefined;
    let eventBindings: ProjectionEventBindings | undefined;
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.CallSite && record.callerId !== undefined) {
        const source = invocationPlacement?.owner(record.callerId);
        const direct = members.has(record.callerId);
        if (!direct && source === undefined) continue;
        const sourceOwner = source?.ownerId ?? record.callerId;
        const contributions = ProjectionRelations.invocations(
          record,
          knowledge,
          (_caller, target) =>
            relation(sourceOwner, invocationPlacement?.owner(target)?.ownerId ?? target),
        );
        for (const contribution of contributions) {
          const target = invocationPlacement?.owner(contribution.targetId);
          if (!direct && target === undefined) continue;
          const targetOwner = target?.ownerId ?? contribution.targetId;
          const rolledUp = sourceOwner !== record.callerId || targetOwner !== contribution.targetId;
          if (rolledUp && sourceOwner === targetOwner) {
            hiddenInvocations.add(record.id);
            continue;
          }
          const premiseIds = [...(source?.supportIds ?? []), ...(target?.supportIds ?? [])];
          contribute(
            'invocation',
            sourceOwner,
            ProjectionRelations.withPremiseSupport(contribution, premiseIds, knowledge),
            targetOwner,
            undefined,
            rolledUp,
          );
        }
        if (contributions.length === 0) unresolved.add(record.id);
      } else if (record.kind === RecordKinds.ModuleReferenceResolution) {
        const written = this.#records.get(record.referenceId);
        if (written?.kind !== RecordKinds.WrittenModuleReference || !members.has(written.moduleId))
          continue;
        const contribution = ProjectionRelations.resolvedModule(record, knowledge, relation);
        if (contribution !== undefined) {
          resolvedModules.add(written.id);
          contribute('module-reference', written.moduleId, contribution);
        }
      } else if (record.kind === RecordKinds.NextjsAppRouter.ComponentUse) {
        const reference = ProjectionComponentUses.reference(record, this.#records);
        if (reference === undefined || !members.has(reference.moduleId)) continue;
        const contribution = ProjectionComponentUses.derive(record, knowledge, relation);
        if (contribution === undefined) {
          unresolved.add(record.id);
          retainSubjects(reference.moduleId, [record.id]);
        } else contribute('framework-reference', reference.moduleId, contribution);
      } else if (record.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment) {
        authorization ??= new ProjectionAuthorization(
          knowledge,
          this.#snapshot.associations,
          this.#excludedDeclarations,
          this.#contextFacts?.associations,
        );
        const owner = authorization.owner(record, members);
        if (owner === undefined) continue;
        const checks = authorization.contributions(record, (_source, target) =>
          relation(owner, target),
        );
        for (const contribution of checks)
          contribute(
            'authorization',
            owner,
            contribution,
            contribution.targetId,
            undefined,
            owner !== contribution.sourceId,
          );
        if (checks.length === 0) retainSubjects(owner, [record.id]);
        if (
          record.extensions?.[ExtensionFields.AuthBackendBridge.AuthHandoffResolution]?.[0] !==
            'resolved' ||
          checks.length < ProjectionAuthorization.gateIds(record).length
        )
          unresolved.add(record.id);
      } else if (record.kind === RecordKinds.Frontend.EventHandlerBinding) {
        eventBindings ??= new ProjectionEventBindings(knowledge, this.#snapshot.associations);
        for (const { owner, event, contribution } of eventBindings.forBinding(
          record,
          members,
          relation,
        )) {
          if (contribution === undefined) {
            unresolved.add(record.id);
            retainSubjects(owner, [record.id]);
          } else
            contribute(
              'event-binding',
              owner,
              contribution,
              contribution.targetId,
              event,
              owner !== contribution.sourceId,
            );
        }
      } else if (record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment) {
        requests ??= new ProjectionHttpRelations(this.#records, this.#snapshot);
        const source = requests.owners(record, members);
        if (source.length === 0) continue;
        receivers.add(record.id);
        if (requests.forAssessment(record, members).length === 0) unresolved.add(record.id);
      }
    }
    for (const { ownerId, targetOwnerId, method, contribution } of requests?.forScope(members) ??
      []) {
      contribute('request', ownerId, contribution, targetOwnerId, method);
    }
    const writes = new ProjectionBackendWrites(
      knowledge,
      this.#snapshot.associations,
      this.#excludedDeclarations,
    );
    for (const write of writes.forScope(members, relation)) {
      if (write.contribution === undefined) {
        unresolved.add(write.claimId);
        if (write.subjects !== undefined) retainSubjects(write.sourceOwner, write.subjects);
      } else
        contribute(
          'effect',
          write.sourceOwner,
          write.contribution,
          write.targetOwner,
          write.action,
          write.sourceOwner !== write.contribution.sourceId ||
            write.targetOwner !== write.contribution.targetId,
        );
    }
    if (includeSql) {
      for (const definition of this.#snapshot.associations) {
        if (
          definition.kind !== AssociationKinds.SqlDatabase.SpecifiesStatementEffect ||
          !members.has(definition.sourceId)
        )
          continue;
        const effect = ProjectionSqlEffects.derive(definition, knowledge, relation);
        if (effect === undefined) unresolved.add(definition.targetId);
        else
          contribute(
            'effect',
            definition.sourceId,
            effect.contribution,
            effect.contribution.targetId,
            effect.action,
          );
      }
    }
    for (const record of this.#records.values()) {
      if (
        record.kind === RecordKinds.WrittenModuleReference &&
        members.has(record.moduleId) &&
        !resolvedModules.has(record.id)
      )
        unresolved.add(record.id);
    }
    const relationships = [...groups.values()].map(
      ({ family, sourceNodeId, targetNodeId, contributions, rolledUp }) => {
        contributions.sort(
          (a, b) =>
            this.#compare(a.sourceId, b.sourceId) ||
            this.#compare(a.targetId, b.targetId) ||
            this.#compare(
              CanonicalIdentity.serialize(a.witness, 'preserve'),
              CanonicalIdentity.serialize(b.witness, 'preserve'),
            ),
        );
        const edge = {
          kind: 'relation',
          family,
          derivation: contributions.length === 1 && !rolledUp ? 'derived' : 'aggregated',
          sourceNodeId,
          targetNodeId,
          contributions,
        } as const satisfies Omit<RelationEdge, 'id'>;
        const id = ProjectionKeys.relation(scopeId, edge);
        this.#interactionGroups.set(
          id,
          contributions.map((contribution) => ({
            id: ProjectionKeys.interaction(id, contribution),
            contribution,
            sourceLabel: this.#label(this.#record(contribution.sourceId)).label,
            targetLabel: this.#label(this.#record(contribution.targetId)).label,
          })),
        );
        return { ...edge, id, contributions: contributions.slice(0, relationshipPreviewLimit) };
      },
    );
    const affected = this.#relationshipContextExclusions(members, rollUpInvocations, includeSql);
    for (const id of affected.subjects) unresolved.delete(id);
    const unseen: Disclosure[] = [];
    if (unresolved.size > 0)
      unseen.push({ reason: 'unresolved-target', related: this.#set(unresolved) });
    if (affected.owners.size > 0)
      unseen.push({ reason: 'context-excluded', related: this.#set(affected.owners) });
    if (hiddenInvocations.size > 0)
      unseen.push({ reason: 'opaque-interior', related: this.#set([...hiddenInvocations]) });
    return { relationships, receivers, unseen, oversizedWitness };
  }

  #relationshipContextExclusions(
    members: ReadonlySet<string>,
    rollUpInvocations: boolean,
    includeSql: boolean,
  ): { owners: Set<string>; subjects: Set<string> } {
    const owners = new Set<string>();
    const subjects = new Set<string>();
    const excluded = (owner: string, subject: string) => {
      owners.add(owner);
      subjects.add(subject);
    };
    const raw = this.#contextFacts;
    if (raw === undefined) return { owners, subjects };
    const records = new Map<string, SirRecord>(raw.records.map((record) => [record.id, record]));
    const missing = (id: string) => !this.#records.has(id) && this.#bases(id).length === 0;
    const knowledge = ProjectionRelations.knowledge(
      records,
      raw.provenance.facts,
      raw.provenance.associations,
    );
    const placements = rollUpInvocations
      ? new InvocationPlacement(members, records, raw.associations)
      : undefined;
    let receivers: ProjectionHttpRelations | undefined;
    let authorization: ProjectionAuthorization | undefined;
    let eventBindings: ProjectionEventBindings | undefined;
    let applicableEvents: ProjectionEventBindings | undefined;
    for (const record of records.values()) {
      if (record.kind === RecordKinds.CallSite && record.callerId !== undefined) {
        const direct = members.has(record.callerId);
        const source = placements?.owner(record.callerId);
        if (!direct && source === undefined) continue;
        const path = ProjectionRelations.callPath(record, records)?.map(({ id }) => id) ?? [];
        for (const contribution of ProjectionRelations.invocations(
          record,
          knowledge,
          () => 'outgoing',
        )) {
          const { witness, targetId, qualifierIds } = contribution;
          const target = placements?.owner(targetId);
          if (!direct && target === undefined) continue;
          if (
            witness.kind === 'binding' &&
            [
              record.callerId,
              record.id,
              witness.writtenReferenceId,
              targetId,
              ...path,
              ...qualifierIds,
              ...witness.bindingIds,
              ...(source?.supportIds ?? []),
              ...(target?.supportIds ?? []),
            ].some(missing)
          )
            excluded(source?.ownerId ?? record.callerId, record.id);
        }
      } else if (record.kind === RecordKinds.ModuleReferenceResolution) {
        const written = records.get(record.referenceId);
        if (written?.kind !== RecordKinds.WrittenModuleReference || !members.has(written.moduleId))
          continue;
        const compatible = ProjectionRelations.resolvedModule(record, knowledge, () => 'outgoing');
        if (
          compatible?.witness.kind === 'qualified' &&
          compatible.witness.orderedWitness.some(missing)
        )
          excluded(written.moduleId, written.id);
      } else if (record.kind === RecordKinds.NextjsAppRouter.ComponentUse) {
        const reference = ProjectionComponentUses.reference(record, records);
        if (reference === undefined || !members.has(reference.moduleId)) continue;
        const expected = ProjectionComponentUses.derive(record, knowledge, () => 'outgoing');
        if (
          expected?.witness.kind !== 'qualified' ||
          ![record.id, ...expected.witness.orderedWitness].some(missing)
        )
          continue;
        const applicable = this.#records.get(record.id);
        if (
          applicable?.kind !== RecordKinds.NextjsAppRouter.ComponentUse ||
          ProjectionComponentUses.derive(
            applicable,
            this.#relationshipKnowledge(),
            () => 'outgoing',
          ) === undefined
        )
          excluded(reference.moduleId, record.id);
      } else if (record.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment) {
        authorization ??= new ProjectionAuthorization(knowledge, raw.associations);
        const owner = authorization.owner(record, members);
        if (
          owner !== undefined &&
          authorization
            .contributions(record, () => 'outgoing')
            .some(
              ({ witness }) =>
                witness.kind === 'qualified' &&
                [witness.recordId, ...witness.orderedWitness].some(missing),
            )
        )
          excluded(owner, record.id);
      } else if (record.kind === RecordKinds.Frontend.EventHandlerBinding) {
        eventBindings ??= new ProjectionEventBindings(knowledge, raw.associations);
        applicableEvents ??= new ProjectionEventBindings(
          this.#relationshipKnowledge(),
          this.#snapshot.associations,
        );
        const applicable = this.#records.get(record.id);
        const checkedOwners = new Set(
          applicable?.kind === RecordKinds.Frontend.EventHandlerBinding
            ? [...applicableEvents.forBinding(applicable, members, () => 'outgoing')].flatMap(
                ({ owner, contribution }) => (contribution === undefined ? [] : [owner]),
              )
            : [],
        );
        for (const { owner, contribution } of eventBindings.forBinding(
          record,
          members,
          () => 'outgoing',
        )) {
          const witness = contribution?.witness;
          if (
            witness?.kind === 'qualified' &&
            !checkedOwners.has(owner) &&
            [witness.recordId, ...witness.orderedWitness].some(missing)
          )
            excluded(owner, record.id);
        }
      } else if (record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment) {
        receivers ??= new ProjectionHttpRelations(records, raw);
        for (const { ownerId, contribution } of receivers.forAssessment(record, members))
          if (missing(record.id) || contribution.witness.orderedWitness.some(missing))
            excluded(ownerId, record.id);
      }
    }
    if (includeSql) {
      for (const definition of raw.associations) {
        if (
          definition.kind !== AssociationKinds.SqlDatabase.SpecifiesStatementEffect ||
          !members.has(definition.sourceId)
        )
          continue;
        const result = ProjectionSqlEffects.derive(definition, knowledge, () => 'outgoing');
        const witness = result?.contribution.witness;
        if (
          witness?.kind === 'qualified' &&
          [witness.recordId, ...witness.orderedWitness].some(missing)
        )
          excluded(definition.sourceId, definition.targetId);
      }
    }
    const writes = new ProjectionBackendWrites(knowledge, raw.associations);
    for (const write of writes.forScope(members, () => 'outgoing')) {
      const witness = write.contribution?.witness;
      if (
        write.targetOwner !== undefined &&
        witness?.kind === 'qualified' &&
        [write.claimId, ...witness.orderedWitness].some(missing)
      )
        excluded(
          members.has(write.sourceOwner) ? write.sourceOwner : write.targetOwner,
          write.claimId,
        );
    }
    for (const association of raw.associations) {
      const { id, kind, sourceId, targetId } = association;
      if (!ProjectionRelations.isWorkImplementation(kind)) continue;
      const owner = members.has(sourceId) ? sourceId : members.has(targetId) ? targetId : undefined;
      if (
        owner === undefined ||
        ProjectionRelations.workImplementation(association, knowledge, () => 'outgoing') ===
          undefined
      )
        continue;
      const applicable = ProjectionRelations.workImplementation(
        association,
        this.#relationshipKnowledge(),
        () => 'outgoing',
      );
      if (applicable === undefined) excluded(owner, id);
    }
    return { owners, subjects };
  }

  #memberRoutes(
    owners: ReadonlyMap<string, readonly string[]>,
    routes: ReadonlyMap<string, readonly RouteStep[]>,
  ): ReadonlyMap<string, readonly RouteStep[] | undefined> {
    return new Map(
      [...owners].flatMap(([id, placements]) =>
        placements.length === 1 && placements[0] !== undefined
          ? [[id, routes.get(placements[0])]]
          : [],
      ),
    );
  }

  #flowRoute(request: EngineRequest, root: string, id: string): readonly RouteStep[] | undefined {
    if (request.schemaVersion !== scopedProjectionVersion || request.scope.anchor.kind !== 'record')
      return undefined;
    const path: RouteStep[] = [];
    let child = id;
    while (child !== root && path.length < 64) {
      const record = this.#record(child);
      if (!('placement' in record) || record.placement?.kind !== 'child') return undefined;
      const step = this.#navigation.step('behaviour', record.placement.parentId, child);
      if (step === undefined) return undefined;
      path.unshift(step);
      child = step.fromId;
    }
    if (child !== root) return undefined;
    if (request.scope.anchor.recordId !== root) {
      const step = this.#navigation.step('body', request.scope.anchor.recordId, root);
      if (step === undefined) return undefined;
      path.unshift(step);
    }
    return [...request.scope.route, ...path];
  }

  #withDestinations<Scene extends EngineScene<EngineRequest>>(
    scene: Scene,
    routes: ReadonlyMap<string, readonly RouteStep[] | undefined>,
    contextChoices?: ReadonlyMap<string, WorkflowContextEligibility>,
  ): Scene {
    if (scene.request.schemaVersion !== scopedProjectionVersion) return scene;
    const entries =
      scene.kind === 'graph'
        ? scene.nodes.map((node) => ({
            selectionId: node.id,
            recordId: node.identity === 'primary' ? node.primaryId : node.canonicalId,
            navigation: node.navigation,
          }))
        : scene.page.entries.map(({ recordId, navigation }) => ({
            selectionId: recordId,
            recordId,
            navigation,
          }));
    const destinations = entries.flatMap(({ selectionId, recordId, navigation }) => {
      const origin = routes.get(selectionId);
      if (origin === undefined) return [];
      return navigation.flatMap((action, actionIndex): readonly ScopedDestination[] => {
        if (action.kind === 'expand-inline') {
          return scene.kind === 'graph'
            ? [{ selectionId, actionIndex, route: scene.request.scope.route }]
            : [];
        }
        if (action.lens === 'summary') return [];
        const target = action.kind === 'open-focus' ? action.anchorId : action.targetId;
        const step =
          action.kind === 'follow-reference'
            ? this.#navigation.step('referenced-target', recordId, target)
            : undefined;
        if (step === undefined && (action.kind === 'follow-reference' || target !== recordId))
          return [];
        const route = step === undefined ? origin : [...origin, step];
        const eligibility = action.lens === 'workflow' ? contextChoices?.get(target) : undefined;
        if (route.length > 64 || eligibility?.kind === 'unavailable') return [];
        return [
          {
            selectionId,
            actionIndex,
            route,
            ...(eligibility?.kind === 'qualified' ? { eligibleContextIds: eligibility.ids } : {}),
          },
        ];
      });
    });
    return destinations.length === 0 ? scene : { ...scene, destinations };
  }

  #common<Request extends EngineRequest>(
    request: Request,
    scopeId: string,
    root: string,
    members: ReadonlySet<string>,
  ): SceneCommon<Request> {
    const rootRecord = this.#record(root);
    const owner = 'ownerId' in rootRecord ? rootRecord.ownerId : undefined;
    const coverage = this.#snapshot.coverage
      .filter((c) => members.has(c.subjectId) || c.subjectId === owner)
      .toSorted(ProjectionPaging.compareCoverage);
    const excluded = [...members].filter((id) => this.#contextExclusions?.has(id));
    return {
      schemaVersion: request.schemaVersion,
      request,
      scopeId,
      sceneId: ProjectionKeys.scene(
        scopeId,
        this.#scopedCursor === undefined ? request : { ...request, cursor: this.#scopedCursor },
      ),
      sourceStatus: this.#sourceStatus,
      disclosures:
        excluded.length === 0 ? [] : [{ reason: 'context-excluded', related: this.#set(excluded) }],
      scopeMembers: this.#set(members),
      coverage,
    };
  }

  #primary(
    common: Pick<SceneCommon<EngineRequest>, 'request' | 'scopeId'>,
    id: string,
    mode: ProjectionPlacement['mode'],
    members: Iterable<string>,
  ): ProjectionPlacement {
    const record = this.#record(id);
    const { projectionKind, variant, perspectives } = registry.recordKinds[record.kind];
    const perspective = common.request.scope.perspective;
    if (projectionKind === null || !perspectives.some((allowed) => allowed === perspective)) {
      throw new ProjectionScopeError(
        `Record kind ${record.kind} is ineligible for this perspective`,
      );
    }
    const roles = (this.#roles.get(id) ?? []).toSorted(
      (a, b) => this.#compare(a.roleIri, b.roleIri) || this.#compare(a.claimId, b.claimId),
    );
    const disclosures: Disclosure[] = [];
    const gaps = this.#gaps.get(id);
    if (gaps !== undefined)
      disclosures.push({ reason: 'analysis-gap', subjectId: id, related: this.#set(gaps) });
    if (
      record.kind === RecordKinds.CallSite &&
      (this.#scopedRequest === undefined
        ? record.applicableBindingIds.length === 0
        : !record.applicableBindingIds.some((id) => this.#records.has(id)))
    ) {
      disclosures.push({
        reason: 'unresolved-target',
        subjectId: id,
        related: this.#set([record.targetReferenceId]),
      });
    }
    const navigation: NavigationAction[] = [];
    if (common.request.mode === 'control-flow')
      navigation.push(...this.#navigation.executionActions(record));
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
    const represented = this.#set(members);
    return {
      id: ProjectionKeys.key('node', [common.scopeId, 'primary', id]),
      identity: 'primary',
      kind: projectionKind,
      recordKind: record.kind,
      variant,
      primaryId: id,
      ...this.#label(record),
      mode,
      represented,
      endpointMembers: represented,
      contributingRecordIds: roles.map((role) => role.claimId),
      membershipSupportIds: [],
      facets: [],
      supportBases: this.#bases(id),
      roles,
      navigation,
      disclosures,
    };
  }

  #place(
    scopeId: string,
    members: ReadonlySet<string>,
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
    id: string,
    owners?: ReadonlyMap<string, readonly string[]>,
  ): string {
    if (!members.has(id)) return this.#alias(scopeId, id, 'outside-scope', nodes);
    if (owners === undefined) return ProjectionKeys.key('node', [scopeId, 'primary', id]);
    const placements = owners.get(id);
    if (placements?.length === 1 && placements[0] !== undefined) return placements[0];
    return this.#alias(scopeId, id, 'unrepresented-in-scope', nodes);
  }

  #alias(
    scopeId: string,
    id: string,
    reason: BoundaryNode['reason'],
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
  ): string {
    const nodeId = ProjectionKeys.key('node', [scopeId, 'alias', id, reason]);
    const record = this.#record(id);
    nodes.set(nodeId, {
      id: nodeId,
      identity: 'alias',
      kind: 'BoundaryReference',
      variant: 'boundary-reference',
      canonicalId: id,
      recordKind: record.kind,
      label: this.#label(record).label,
      reason,
      navigation: [],
      disclosures: [],
    });
    return nodeId;
  }

  #port(
    scopeId: string,
    members: ReadonlySet<string>,
    flow: Record_ControlFlowTransition,
    direction: Port['direction'],
    placement: ProjectionPlacement | undefined,
    nodes: Map<string, BoundaryNode | ProjectionPlacement>,
  ): Port {
    const endpointId = direction === 'out' ? flow.sourceId : flow.targetId;
    const boundary = members.has(endpointId) ? 'unrepresented-in-scope' : 'outside-scope';
    const nodeId = placement?.id ?? this.#alias(scopeId, endpointId, boundary, nodes);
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

  #fallback<Request extends EngineRequest>(
    common: SceneCommon<Request>,
    root: string,
    direct: readonly string[],
    reason: MemberListScene['reason'] = 'budget',
  ): MemberCandidate<Request> {
    const lexical = direct
      .map((id) => this.#record(id))
      .filter((rec) => rec.kind !== RecordKinds.ControlPoint)
      .sort((a, b) => {
        const position = (r: SirRecord): number =>
          'placement' in r && r.placement?.kind === 'child' ? r.placement.sourceOrder : 0;
        return position(a) - position(b) || this.#compare(a.id, b.id);
      });
    const executable =
      common.request.mode === 'control-flow' ||
      this.#record(root).kind === RecordKinds.BehaviorGroup;
    const perspective = common.request.scope.perspective;
    const entries: MemberEntry[] = lexical.map((record) => ({
      recordId: record.id,
      recordKind: record.kind,
      ...this.#label(record),
      navigation: executable
        ? [
            ...this.#navigation.executionActions(record),
            ...(this.#children.has(record.id)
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
        : this.#navigation.actions(record.id, perspective),
    }));
    const request =
      this.#scopedCursor === undefined
        ? common.request
        : { ...common.request, cursor: this.#scopedCursor };
    const page = this.#paging.page(common.scopeId, request, entries);
    const presented = this.#presentCoverage(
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

  #presentCoverage<Request extends EngineRequest>(
    common: SceneCommon<Request>,
    visible: ReadonlySet<string>,
  ): SceneCommon<Request> {
    // Coverage in the pinned scene contract is a bounded presentation list.
    const limit = 256;
    const preferred =
      common.coverage.length > limit
        ? common.coverage.toSorted(
            (a, b) => Number(visible.has(b.subjectId)) - Number(visible.has(a.subjectId)),
          )
        : common.coverage;
    const coverage = preferred
      .slice(0, limit)
      .map((entry) => ProjectionPaging.coverageEntry(entry));
    const omitted = [
      ...preferred.slice(limit).map(({ subjectId }) => subjectId),
      ...coverage.flatMap(({ omitted }) => omitted),
    ];
    const visibleCoverage = coverage.map(({ entry }) => entry);
    if (omitted.length === 0) return { ...common, coverage: visibleCoverage };
    return {
      ...common,
      coverage: visibleCoverage,
      disclosures: [
        ...common.disclosures,
        {
          reason: 'view-filtered',
          related: this.#set(omitted),
        },
      ],
    };
  }

  #record(id: string): SirRecord {
    const record = this.#records.get(id);
    if (record === undefined) throw new ProjectionScopeError('The requested record is unavailable');
    return record;
  }

  #descendants(root: string): Set<string> {
    const queue = [root];
    const visited = new Set<string>();
    for (const id of queue) {
      if (visited.has(id)) continue;
      visited.add(id);
      for (const child of this.#children.get(id) ?? []) queue.push(child);
    }
    return visited;
  }

  #exceeds(request: EngineRequest, primary: number, nodes: number, edges: number): boolean {
    const { maxPrimary, maxNodes, maxEdges } = request.budget;
    return primary > maxPrimary || nodes > maxNodes || edges > maxEdges;
  }

  #label(record: SirRecord): Pick<MemberEntry, 'label' | 'labelBasis'> {
    if (record.kind === RecordKinds.WorkflowStep && record.descriptiveName === undefined) {
      const participant = this.#record(record.participantId);
      return this.#label(participant);
    }
    if (
      this.#scopedRequest !== undefined &&
      record.kind === RecordKinds.CallSite &&
      record.descriptiveName === undefined
    ) {
      const written = this.#records.get(record.targetReferenceId);
      if (
        written?.kind === RecordKinds.WrittenCallTargetReference &&
        written.writtenReferenceText.length <= 512
      )
        return { label: written.writtenReferenceText, labelBasis: 'technical-name' };
    }
    return ProjectionNavigation.label(record);
  }

  #registerSupport(
    id: string,
    supports: readonly { readonly basis: SupportBasis; readonly contextId?: string }[],
  ): void {
    const current = this.#support.get(id) ?? new Set<SupportBasis>();
    for (const { basis } of supports) current.add(basis);
    this.#support.set(id, current);
    if (this.#scopedRequest !== undefined) {
      const qualified = this.#supportContexts.get(id) ?? new Set<string>();
      for (const { contextId } of supports) if (contextId !== undefined) qualified.add(contextId);
      if (qualified.size > 0) this.#supportContexts.set(id, qualified);
    }
  }

  #bases(id: string): readonly SupportBasis[] {
    return [...(this.#support.get(id) ?? [])].sort();
  }

  #contextsFor(id: string): readonly string[] {
    return [...(this.#supportContexts.get(id) ?? [])].sort();
  }

  #relationshipKnowledge(): RelationshipKnowledge {
    return (this.#relationKnowledge ??= ProjectionRelations.knowledge(
      this.#records,
      this.#snapshot.provenance.facts,
      this.#snapshot.provenance.associations,
    ));
  }

  #relation(
    scope: ReadonlySet<string>,
    source: string,
    target: string,
  ): 'incoming' | 'outgoing' | 'internal' {
    if (!scope.has(source)) return 'incoming';
    return scope.has(target) ? 'internal' : 'outgoing';
  }

  #set(ids: Iterable<string>): RecordSet {
    const sorted = [...new Set(ids)].sort();
    // The pinned projection schema bounds inline sets to 256 records.
    if (sorted.length <= 256) return { kind: 'inline', ids: sorted };
    const digest = this.#memberDigest(sorted);
    const handle = 'manifest:' + digest;
    this.#manifests.set(handle, Object.freeze(sorted));
    return { kind: 'manifest', count: sorted.length, digest, handle };
  }

  #memberDigest(ids: readonly string[]): string {
    return CanonicalIdentity.sha256(CanonicalIdentity.serialize(ids, 'preserve'));
  }

  #sort<Item extends { readonly id: string }>(items: Iterable<Item>): Item[] {
    return [...items].sort((a, b) => this.#compare(a.id, b.id));
  }

  #compare(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  #append<Value>(map: Map<string, Value[]>, key: string, value: Value): void {
    const collection = map.get(key) ?? [];
    collection.push(value);
    map.set(key, collection);
  }
}
