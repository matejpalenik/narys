import type {
  Association,
  AssertionSupport,
  Record_BehaviorPath,
  Record_frontend_backend_bridge_ReceiverAssessment,
  SirRecord,
} from '@narys/sir';
import type { ReadableSirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';
import type {
  Edge,
  GraphScene,
  Node,
  Port,
  ProjectionScene,
  RecordSet,
  RelationContribution,
} from '../contract/generated/model';
import type {
  AssertionEntry,
  Citation,
  Detail,
  EvidenceLocation,
  InspectorRequest,
  InspectorResponse,
  Overview,
  Page,
  PageRequest,
  RecordBrief,
  ResponseBinding,
  Selection,
  SourceResult,
  Subject,
  SupportEntry,
  WorkflowProgressionDetail,
} from '../inspector/src/model';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  EvidenceIssue,
  EvidenceVerificationError,
  type PinnedEvidence,
} from '@narys/workspace/semantic-model/domain/source-evidence';
import { ProjectionKeys } from './projection-keys';
import { ProjectionPaging } from './projection-paging';
import { ProjectionScopeError } from './sir-projection';

interface SelectionKnowledge {
  readonly label: string;
  readonly subject?: SirRecord;
  readonly node?: Node;
  readonly members: readonly string[];
  readonly records: Set<string>;
  readonly associations: Set<string>;
  readonly navigation: Overview['navigation'];
  readonly roles: Overview['roles'];
  readonly disclosures: Overview['disclosures'];
  readonly detail: Detail;
}

interface SupportedAssertion {
  readonly entry: AssertionEntry;
  readonly supports: readonly AssertionSupport[];
}

// The overview wire contract bounds the coverage and gap lists. The subject list is paged.
const overviewListSize = 64;

/** Resolves inspector content solely from a trusted projection selection and its pinned snapshot. */
export class SirInspector {
  private readonly snapshot: ReadableSirSnapshot;
  private readonly scene: ProjectionScene;
  private readonly records: ReadonlyMap<string, SirRecord>;
  private readonly associations: ReadonlyMap<string, Association>;

  constructor(
    snapshot: ReadableSirSnapshot,
    scene: ProjectionScene,
    private readonly evidence: PinnedEvidence,
    private readonly manifest?: (
      set: Extract<RecordSet, { kind: 'manifest' }>,
    ) => readonly string[],
  ) {
    if (
      scene.request.scope.snapshotId !== snapshot.snapshotId ||
      scene.scopeId !== ProjectionKeys.scope(scene.request.scope) ||
      scene.sceneId !== ProjectionKeys.scene(scene.scopeId, scene.request)
    ) {
      throw new ProjectionScopeError('Inspector scene does not identify this snapshot and scope');
    }
    this.snapshot = structuredClone(snapshot);
    this.scene = structuredClone(scene);
    this.records = new Map(this.snapshot.records.map((record) => [record.id, record]));
    this.associations = new Map(
      this.snapshot.associations.map((association) => [association.id, association]),
    );
  }

  /** Returns selection-bound canonical evidence without granting access to arbitrary record IDs. */
  inspect(request: InspectorRequest): InspectorResponse {
    return structuredClone(this.answer(request));
  }

  /** Resolves the exact authorized location without issuing a source-provider read. */
  locate(request: Extract<InspectorRequest, { section: 'source' }>): EvidenceLocation {
    this.verifyBinding(request);
    const selection = this.select(request.selection);
    if (
      !this.citations(selection, this.assertions(selection), request.citation).includes(
        request.evidenceId,
      )
    ) {
      throw new ProjectionScopeError('Source is absent from the selected citation');
    }
    return this.location(request.evidenceId);
  }

  private answer(request: InspectorRequest): InspectorResponse {
    this.verifyBinding(request);
    const binding: ResponseBinding = {
      schemaVersion: request.schemaVersion,
      snapshotId: request.snapshotId,
      sceneId: request.sceneId,
      selection: request.selection,
      scopeId: this.scene.scopeId,
      context: this.scene.request.scope.context,
      sourceStatus: this.scene.sourceStatus,
    };
    const selection = this.select(request.selection);
    const assertions = this.assertions(selection);
    switch (request.section) {
      case 'overview':
        return {
          ...binding,
          section: 'overview',
          data: this.overview(selection, assertions.length),
        };
      case 'members':
        return {
          ...binding,
          section: 'members',
          page: this.page(
            selection.members.map((id) => this.brief(id)),
            request.page,
          ),
        };
      case 'subjects': {
        const subjects: Subject[] = [
          ...[...selection.records]
            .sort()
            .map((id) => ({ kind: 'record' as const, record: this.brief(id) })),
          ...[...selection.associations]
            .sort()
            .map((id) => ({ kind: 'association' as const, association: this.association(id) })),
        ];
        return { ...binding, section: 'subjects', page: this.page(subjects, request.page) };
      }
      case 'assertions':
        return {
          ...binding,
          section: 'assertions',
          page: this.page(
            assertions.map((entry) => entry.entry),
            request.page,
          ),
        };
      case 'supports': {
        const selected = this.assertion(assertions, request.assertionId);
        return {
          ...binding,
          section: 'supports',
          assertionId: request.assertionId,
          page: this.page(
            this.supports(selected).map((support) => support.entry),
            request.page,
          ),
        };
      }
      case 'evidence': {
        const page = this.page(
          this.citations(selection, assertions, request.citation),
          request.page,
        );
        return {
          ...binding,
          section: 'evidence',
          citation: request.citation,
          page: { ...page, entries: page.entries.map((id) => this.location(id)) },
        };
      }
      case 'source': {
        const citations = this.citations(selection, assertions, request.citation);
        if (!citations.includes(request.evidenceId))
          throw new ProjectionScopeError('Source is absent from the selected citation');
        return {
          ...binding,
          section: 'source',
          citation: request.citation,
          data: this.source(request.evidenceId),
        };
      }
    }
  }

  private verifyBinding(request: InspectorRequest): void {
    if (
      request.snapshotId !== this.snapshot.snapshotId ||
      request.sceneId !== this.scene.sceneId ||
      request.schemaVersion !== this.scene.schemaVersion
    )
      throw new ProjectionScopeError('Inspector selection does not match the scene');
  }

  private select(selection: Selection): SelectionKnowledge {
    let selected: SelectionKnowledge;
    if (selection.kind === 'node') {
      const node = this.graph().nodes.find((candidate) => candidate.id === selection.id);
      if (node === undefined) throw new ProjectionScopeError('Inspector node is not in this scene');
      const id = node.identity === 'primary' ? node.primaryId : node.canonicalId;
      selected = this.selectRecord(id, node.label, node.navigation, node);
    } else if (selection.kind === 'member' && this.scene.kind === 'member-list') {
      const entry = this.scene.page.entries.find((member) => member.recordId === selection.id);
      if (entry === undefined)
        throw new ProjectionScopeError('Inspector member is not in this page');
      selected = this.selectRecord(entry.recordId, entry.label, entry.navigation);
    } else if (selection.kind === 'edge' || selection.kind === 'port') {
      selected = this.selectRelationship(selection);
    } else throw new ProjectionScopeError('Selection is unavailable in this scene');
    for (const record of this.records.values()) {
      if (record.kind === 'AnalysisGap' && selected.records.has(record.subjectId))
        selected.records.add(record.id);
    }
    return selected;
  }

  private selectRecord(
    id: string,
    label: string,
    navigation: Overview['navigation'],
    node?: Node,
  ): SelectionKnowledge {
    const subject = this.record(id);
    const records = new Set([id]);
    const associations = new Set<string>();
    let members: readonly string[] = [];
    let roles: Overview['roles'];
    if (node?.identity === 'primary') {
      const represented =
        node.represented.kind === 'inline'
          ? node.represented.ids
          : this.manifest?.(node.represented);
      if (represented === undefined)
        throw new ProjectionScopeError('Selection requires a member manifest');
      members = represented.filter((member) => member !== id).toSorted();
      roles = node.roles;
      for (const contributor of node.contributingRecordIds)
        records.add(this.record(contributor).id);
      for (const witness of node.membershipSupportIds) {
        if (this.records.has(witness)) records.add(witness);
        else associations.add(this.association(witness).id);
      }
    } else {
      roles = this.snapshot.records.flatMap((record) =>
        record.kind === 'SemanticRoleClaim' && record.subjectId === id
          ? [{ claimId: record.id, roleIri: record.roleIri, basis: record.basis }]
          : [],
      );
    }
    for (const role of roles) {
      const claim = this.record(role.claimId);
      if (
        claim.kind !== 'SemanticRoleClaim' ||
        claim.subjectId !== id ||
        claim.roleIri !== role.roleIri ||
        claim.basis !== role.basis
      ) {
        throw new ProjectionScopeError('Semantic role does not identify the selected record');
      }
      records.add(claim.id);
    }
    for (const action of navigation) {
      if (action.kind !== 'open-focus' || action.lens !== 'summary') continue;
      const group = this.record(action.anchorId);
      if (group.kind !== 'BehaviorGroup' || group.regionId !== id)
        throw new ProjectionScopeError('Summary navigation does not match the selected region');
      records.add(group.id);
    }
    if (subject.kind === 'BehaviorGroup') members = [...subject.memberIds].sort();
    const detail = this.detail(subject, records, associations);
    return {
      label,
      subject,
      ...(node === undefined ? {} : { node }),
      members,
      records,
      associations,
      navigation,
      roles,
      disclosures: node?.disclosures ?? [],
      detail,
    };
  }

  private detail(record: SirRecord, records: Set<string>, associations: Set<string>): Detail {
    if (record.kind === 'CallSite') {
      const written = this.record(record.targetReferenceId);
      if (written.kind !== 'WrittenCallTargetReference')
        throw new ProjectionScopeError('Invocation lacks a written callable reference');
      records.add(written.id);
      const bindings = record.applicableBindingIds.flatMap((id) => {
        const binding = this.record(id);
        if (binding.kind !== 'TargetBinding' || binding.referenceId !== written.id)
          throw new ProjectionScopeError('Invocation binding belongs to a different reference');
        if (binding.contextId !== undefined) return [];
        records.add(id);
        return [{ bindingId: id, callableId: binding.callableId, level: binding.bindingLevel }];
      });
      if (
        record.placement?.kind === 'child' &&
        this.record(record.placement.parentId).kind === 'Await'
      ) {
        records.add(record.placement.parentId);
      }
      const resolution = bindings.some((binding) => binding.level === 'implementation')
        ? 'implementation-established'
        : bindings.length > 0
          ? 'declared-only'
          : 'unresolved';
      return {
        kind: 'invocation',
        writtenReferenceId: written.id,
        writtenReferenceText: written.writtenReferenceText,
        resolution,
        bindings,
        effectAssessment: 'not-assessed-in-this-view',
      };
    }
    if (record.kind === 'Operation' || record.kind === 'Callable') {
      const inputs: RecordBrief[] = [],
        outcomes: RecordBrief[] = [],
        implementations: RecordBrief[] = [];
      for (const association of this.associations.values()) {
        if (association.sourceId !== record.id) continue;
        const kind = association.kind;
        const destination =
          kind === 'OperationHasInput' || kind === 'CallableHasInput'
            ? inputs
            : kind === 'OperationHasOutcome' || kind === 'CallableHasOutcome'
              ? outcomes
              : kind === 'ImplementedBy'
                ? implementations
                : undefined;
        if (destination === undefined) continue;
        destination.push(this.brief(association.targetId));
        records.add(association.targetId);
        associations.add(association.id);
      }
      const body =
        record.kind === 'Callable'
          ? this.snapshot.records.find(
              (candidate) =>
                'placement' in candidate &&
                candidate.placement?.kind === 'root' &&
                candidate.ownerId === record.id,
            )
          : undefined;
      if (body !== undefined) records.add(body.id);
      return {
        kind: 'contract',
        inputs: this.sort(inputs),
        outcomes: this.sort(outcomes),
        implementations: this.sort(implementations),
        ...(body === undefined ? {} : { bodyId: body.id }),
      };
    }
    if (record.kind === 'BehaviorGroup')
      return {
        kind: 'summary',
        basis: record.basis,
        memberCount: record.memberIds.length,
        internalReachability: 'not-projected',
      };
    if (record.kind === 'WorkflowDefinition') {
      for (const id of record.entryStepIds) records.add(this.record(id).id);
      return {
        kind: 'workflow',
        objective: record.semanticDescription,
        entryStepIds: record.entryStepIds,
      };
    }
    if (record.kind === 'WorkflowStep') {
      records.add(this.record(record.workflowId).id);
      records.add(this.record(record.participantId).id);
      return {
        kind: 'workflow-participation',
        workflowId: record.workflowId,
        participant: this.brief(record.participantId),
        occurrenceEvidenceId: record.occurrenceSpanId,
        ...(record.outcomeSpanId === undefined ? {} : { outcomeEvidenceId: record.outcomeSpanId }),
      };
    }
    return { kind: 'record' };
  }

  private selectRelationship(selection: Selection): SelectionKnowledge {
    const graph = this.graph();
    const port =
      selection.kind === 'port'
        ? graph.ports.find((candidate) => candidate.id === selection.id)
        : undefined;
    const edge =
      selection.kind === 'port'
        ? graph.edges.find(
            (candidate) =>
              candidate.kind === 'control-flow' &&
              (candidate.sourcePortId === port?.id || candidate.targetPortId === port?.id),
          )
        : graph.edges.find((candidate) => candidate.id === selection.id);
    if (edge === undefined)
      throw new ProjectionScopeError('Inspector relationship is not in this scene');
    const records = new Set<string>();
    const associations = new Set<string>();
    const detail =
      edge.kind === 'control-flow'
        ? this.flowDetail(edge, records, port)
        : this.relationDetail(edge, records, associations);
    const label =
      edge.kind === 'control-flow'
        ? (this.record(edge.transitionId).descriptiveName ?? edge.qualifier.transitionKind)
        : edge.family;
    return {
      label,
      detail,
      records,
      associations,
      members: [],
      navigation: [],
      roles: [],
      disclosures: [],
    };
  }

  private flowDetail(
    edge: Extract<Edge, { kind: 'control-flow' }>,
    records: Set<string>,
    port?: Port,
  ): Detail {
    const transition = this.record(edge.transitionId);
    if (transition.kind !== 'ControlFlowTransition' || transition.ownerId !== edge.ownerId) {
      throw new ProjectionScopeError('Selected edge has no matching canonical flow');
    }
    const { sourceId, targetId, guardId, cleanup } = transition;
    if (
      this.graph().ports.find((entry) => entry.id === edge.sourcePortId)?.endpointId !== sourceId ||
      this.graph().ports.find((entry) => entry.id === edge.targetPortId)?.endpointId !== targetId
    ) {
      throw new ProjectionScopeError('Selected edge endpoints do not match canonical flow');
    }
    records.add(transition.id);
    let guardExpression: string | undefined;
    if (guardId !== undefined) {
      const guard = this.record(guardId);
      if (guard.kind !== 'GuardCondition')
        throw new ProjectionScopeError('Selected edge requires a canonical guard');
      records.add(guard.id);
      guardExpression = guard.guardExpression;
    }
    if (cleanup !== undefined) records.add(this.record(cleanup.boundaryId).id);
    return {
      kind: 'control-flow',
      transitionId: transition.id,
      source: this.brief(sourceId),
      target: this.brief(targetId),
      ownerId: edge.ownerId,
      qualifier: edge.qualifier,
      scopeRelation: edge.scopeRelation,
      ...(guardExpression === undefined ? {} : { guardExpression }),
      ...(port === undefined ? {} : { selectedPort: port }),
    };
  }

  private relationDetail(
    edge: Extract<Edge, { kind: 'relation' }>,
    records: Set<string>,
    associations: Set<string>,
  ): Detail {
    const progression: WorkflowProgressionDetail[] = [];
    for (const contribution of edge.contributions) {
      const witness = contribution.witness;
      if (witness.kind === 'qualified' && witness.recordKind === 'WorkflowTransition') {
        progression.push(this.progression(contribution, witness, records));
        continue;
      }
      if (witness.kind !== 'association')
        throw new ProjectionScopeError('Relationship witness is unavailable');
      const canonical = this.association(witness.associationId);
      if (
        canonical.kind !== witness.associationKind ||
        canonical.sourceId !== contribution.sourceId ||
        canonical.targetId !== contribution.targetId
      ) {
        throw new ProjectionScopeError(
          'Selected relationship has no matching canonical association',
        );
      }
      associations.add(canonical.id);
      for (const qualifier of contribution.qualifierIds) records.add(this.record(qualifier).id);
    }
    return {
      kind: 'relation',
      family: edge.family,
      derivation: edge.derivation,
      contributions: edge.contributions,
      ...(progression.length === 0 ? {} : { progression }),
    };
  }

  private progression(
    contribution: RelationContribution,
    witness: Extract<RelationContribution['witness'], { kind: 'qualified' }>,
    records: Set<string>,
  ): WorkflowProgressionDetail {
    const transition = this.record(witness.recordId);
    const scope = this.scene.request.scope;
    const [support, invocation] = witness.orderedWitness;
    if (
      transition.kind !== 'WorkflowTransition' ||
      scope.lens !== 'workflow' ||
      scope.anchor.kind !== 'record' ||
      scope.anchor.recordId !== transition.workflowId ||
      transition.fromStepId !== contribution.sourceId ||
      transition.toStepId !== contribution.targetId ||
      transition.witnessId !== support ||
      transition.invocationId !== invocation ||
      witness.orderedWitness.length !== (invocation === undefined ? 1 : 2) ||
      !this.same(contribution.qualifierIds, transition.conditionEvidenceIds) ||
      !this.same(
        contribution.contextIds,
        transition.contextId === undefined ? [] : [transition.contextId],
      )
    )
      throw new ProjectionScopeError('Selected progression has no matching workflow witness');
    records.add(transition.id);
    const canonical = this.record(transition.witnessId);
    records.add(canonical.id);
    if (invocation !== undefined) records.add(this.record(invocation).id);
    for (const id of transition.conditionEvidenceIds) records.add(this.record(id).id);
    const detail = {
      transitionId: transition.id,
      mechanism: transition.progressionKind,
      basis: transition.basis,
      witnessId: transition.witnessId,
      conditionEvidenceIds: transition.conditionEvidenceIds,
    };
    if (canonical.kind === 'frontend_backend_bridge.ReceiverAssessment') {
      const request = canonical.extensions;
      for (const id of [
        ...(request?.['frontend_backend_bridge.assessedRequest'] ?? []),
        ...(request?.['frontend_backend_bridge.receivingApplication'] ?? []),
        ...(request?.['frontend_backend_bridge.receivingOperation'] ?? []),
      ])
        records.add(this.record(id).id);
      for (const path of this.browserPaths(canonical)) records.add(path.id);
      return detail;
    }
    if (canonical.kind !== 'background_work_and_events.StaticWorkHandoff') return detail;
    const extension = canonical.extensions;
    const [mediator] = extension?.['background_work_and_events.handoffMediator'] ?? [];
    const [claimSiteId] = extension?.['background_work_and_events.handoffClaimSite'] ?? [];
    const [dispatchSiteId] = extension?.['background_work_and_events.handoffDispatchSite'] ?? [];
    if (mediator === undefined || claimSiteId === undefined || dispatchSiteId === undefined)
      throw new ProjectionScopeError('Incomplete canonical work handoff');
    const correlationKeys = extension?.['background_work_and_events.handoffCorrelationKey'] ?? [];
    const correlationEvidenceIds =
      extension?.['background_work_and_events.handoffCorrelationEvidence'] ?? [];
    const eligibilityEvidenceIds =
      extension?.['background_work_and_events.handoffEligibilityEvidence'] ?? [];
    for (const id of [
      mediator,
      claimSiteId,
      dispatchSiteId,
      ...correlationEvidenceIds,
      ...eligibilityEvidenceIds,
    ])
      records.add(this.record(id).id);
    return {
      ...detail,
      handoff: {
        mediator: this.brief(mediator),
        claimSiteId,
        dispatchSiteId,
        correlationKeys,
        correlationEvidenceIds,
        eligibilityEvidenceIds,
      },
    };
  }

  private *browserPaths(
    receiver: Record_frontend_backend_bridge_ReceiverAssessment,
  ): Iterable<Record_BehaviorPath> {
    let [id] = receiver.extensions?.['frontend_backend_bridge.selectedBrowserPath'] ?? [];
    const visited = new Set<string>();
    while (id !== undefined) {
      const path = this.record(id);
      if (path.kind !== 'BehaviorPath' || visited.has(id))
        throw new ProjectionScopeError('Invalid selected browser path');
      visited.add(id);
      yield path;
      id = path.nextPathId;
    }
  }

  private same(observed: readonly string[], expected: readonly string[]): boolean {
    return observed.length === expected.length && expected.every((id) => observed.includes(id));
  }

  private overview(selection: SelectionKnowledge, assertionCount: number): Overview {
    const { label, subject, node, roles, navigation, disclosures, detail } = selection;
    const gapRecords = [...selection.records]
      .map((id) => this.record(id))
      .flatMap((record) =>
        record.kind === 'AnalysisGap'
          ? [{ gapId: record.id, subjectId: record.subjectId, reason: record.reason }]
          : [],
      );
    const coverage = this.snapshot.coverage.filter(({ subjectId }) =>
      selection.records.has(subjectId),
    );
    const limited = gapRecords.length > overviewListSize || coverage.length > overviewListSize;
    return {
      label,
      ...(subject === undefined ? {} : { primary: this.brief(subject.id) }),
      ...(node === undefined
        ? {}
        : { placement: { nodeId: node.id, identity: node.identity, projectionKind: node.kind } }),
      roles,
      navigation,
      disclosures: limited ? [...disclosures, { reason: 'view-filtered' }] : disclosures,
      sceneDisclosures: this.scene.disclosures,
      coverage: coverage
        .slice(0, overviewListSize)
        .map((entry) => ({ ...entry, gapIds: ProjectionPaging.coverageGaps(entry.gapIds).shown })),
      gapRecords: gapRecords.slice(0, overviewListSize),
      detail,
      memberCount: selection.members.length,
      subjectCount: selection.records.size + selection.associations.size,
      assertionCount,
    };
  }

  private assertions(selection: SelectionKnowledge): readonly SupportedAssertion[] {
    const facts: SupportedAssertion[] = [];
    for (const { subjectId, predicateIri, object, supports } of this.snapshot.provenance.facts) {
      if (!selection.records.has(subjectId)) continue;
      const id = this.key('assertion', [
        'fact',
        subjectId,
        predicateIri,
        CanonicalIdentity.serialize(object),
      ]);
      facts.push({
        entry: { kind: 'fact', id, subjectId, predicateIri, object, supportCount: supports.length },
        supports,
      });
    }
    for (const { associationId, supports } of this.snapshot.provenance.associations) {
      if (!selection.associations.has(associationId)) continue;
      const id = this.key('assertion', ['association', associationId]);
      facts.push({
        entry: {
          kind: 'association',
          id,
          association: this.association(associationId),
          supportCount: supports.length,
        },
        supports,
      });
    }
    return facts.sort((a, b) => this.compare(a.entry.id, b.entry.id));
  }

  private assertion(assertions: readonly SupportedAssertion[], id: string): SupportedAssertion {
    const assertion = assertions.find((candidate) => candidate.entry.id === id);
    if (assertion === undefined)
      throw new ProjectionScopeError('Assertion is absent from the selection');
    return assertion;
  }

  private supports(
    assertion: SupportedAssertion,
  ): readonly { readonly entry: SupportEntry; readonly support: AssertionSupport }[] {
    return assertion.supports
      .map((support) => {
        const run = this.snapshot.provenance.runs.find(
          (candidate) => candidate.id === support.runId,
        );
        if (run === undefined)
          throw new ProjectionScopeError('Assertion support requires producer provenance');
        const id = this.key('support', [assertion.entry.id, CanonicalIdentity.serialize(support)]);
        const { basis, contextId, evidenceIds } = support;
        return {
          entry: {
            id,
            run,
            basis,
            ...(contextId === undefined ? {} : { contextId }),
            evidenceCount: evidenceIds.length,
          },
          support,
        };
      })
      .sort((a, b) => this.compare(a.entry.id, b.entry.id));
  }

  private citations(
    selection: SelectionKnowledge,
    assertions: readonly SupportedAssertion[],
    citation: Citation,
  ): readonly string[] {
    if (citation.kind === 'record') {
      if (!selection.records.has(citation.recordId))
        throw new ProjectionScopeError('Record is absent from the selection');
      const record = this.record(citation.recordId);
      if (record.kind !== 'frontend_backend_bridge.ReceiverAssessment')
        return record.evidenceIds.toSorted();
      const request = record.extensions;
      return [
        ...new Set([
          ...record.evidenceIds,
          ...(request?.['frontend_backend_bridge.requestEvidence'] ?? []),
          ...(request?.['frontend_backend_bridge.applicationContextEvidence'] ?? []),
          ...(request?.['frontend_backend_bridge.receivingOperationEvidence'] ?? []),
          ...[...this.browserPaths(record)].flatMap((path) => path.evidenceIds),
        ]),
      ].sort();
    }
    const support = this.supports(this.assertion(assertions, citation.assertionId)).find(
      (candidate) => candidate.entry.id === citation.supportId,
    );
    if (support === undefined)
      throw new ProjectionScopeError('Support is absent from the selected assertion');
    return support.support.evidenceIds.toSorted();
  }

  private location(id: string): EvidenceLocation {
    const record = this.record(id);
    if (record.kind !== 'SourceSpan')
      throw new ProjectionScopeError('Citation does not identify a source span');
    const revision = this.record(record.revisionId);
    if (revision.kind !== 'SourceRevision')
      throw new ProjectionScopeError('Source span has no pinned origin');
    const { repositoryIdentifier, revisionIdentifier } = revision;
    this.evidence.authorizeOrigin({
      repository: repositoryIdentifier,
      revision: revisionIdentifier,
    });
    const {
      revisionId,
      path,
      fileSha256,
      startLine,
      endLine,
      startByte,
      endByteExclusive,
      startColumn,
      endColumn,
      granularity,
    } = record;
    return {
      id,
      revisionId,
      repositoryIdentifier,
      revisionIdentifier,
      path,
      fileSha256,
      startLine,
      endLine,
      startByte,
      endByteExclusive,
      ...(startColumn === undefined ? {} : { startColumn }),
      ...(endColumn === undefined ? {} : { endColumn }),
      granularity,
      origin: revisionId === this.snapshot.sourceRevisionId ? 'primary' : 'external',
    };
  }

  private source(id: string): SourceResult {
    const location = this.location(id);
    const origin = {
      repository: location.repositoryIdentifier,
      revision: location.revisionIdentifier,
    };
    try {
      return { status: 'verified', location, excerpt: this.evidence.verify(origin, location) };
    } catch (error) {
      if (!(error instanceof EvidenceVerificationError)) throw error;
      if (error.issue === EvidenceIssue.Unavailable) return { status: 'unavailable', location };
      return { status: 'integrity-failure', location };
    }
  }

  private page<Value>(entries: readonly Value[], { offset, limit }: PageRequest): Page<Value> {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(limit) ||
      offset < 0 ||
      offset > entries.length ||
      limit < 1 ||
      limit > 64
    ) {
      throw new ProjectionScopeError('Inspector page does not match the selection or contract');
    }
    const end = Math.min(offset + limit, entries.length);
    return {
      entries: entries.slice(offset, end),
      totalKnown: entries.length,
      offset,
      limit,
      ...(end < entries.length ? { nextOffset: end } : {}),
    };
  }

  private graph(): GraphScene {
    if (this.scene.kind !== 'graph')
      throw new ProjectionScopeError('Selection requires a graph scene');
    return this.scene;
  }

  private record(id: string): SirRecord {
    const record = this.records.get(id);
    if (record === undefined) throw new ProjectionScopeError('Inspector record is unavailable');
    return record;
  }

  private association(id: string): Association {
    const association = this.associations.get(id);
    if (association === undefined)
      throw new ProjectionScopeError('Inspector association is unavailable');
    return association;
  }

  private brief(id: string): RecordBrief {
    const record = this.record(id);
    return {
      id,
      recordKind: record.kind,
      label:
        record.kind === 'AnalysisGap' ? record.reason : (record.descriptiveName ?? record.kind),
    };
  }

  private key(kind: 'assertion' | 'support', basis: readonly string[]): string {
    return `${kind}:${CanonicalIdentity.sha256(CanonicalIdentity.tuple(basis))}`;
  }

  private compare(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  private sort<Item extends { readonly id: string }>(items: Item[]): Item[] {
    return items.sort((a, b) => this.compare(a.id, b.id));
  }
}
