import type {
  Association,
  AssertionSupport,
  RecordId,
  Record_BehaviorPath,
  Record_frontend_backend_bridge_ReceiverAssessment,
  SirRecord,
} from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import admissionMapping from '@narys/semantic-model/admission-mapping.json' with { type: 'json' };
import type { SelectedInterpretation } from '../contract/workspace-inspection-provenance';
import type {
  Edge,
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
import {
  scopedProjectionVersion,
  type ProjectionTransportVersion,
  type ProjectionInspectionRequest,
  type ProjectionInspectionResponse,
  type ScopedExactScene,
  type ScopedContributionEntry,
  type ScopedContributionPageRequest,
  type ScopedContributionPageResponse,
  type ScopedUnresolvedWrite,
  type ScopedAuthorizationCase,
} from '../contract/scoped/model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  EvidenceIssue,
  EvidenceVerificationError,
  type PinnedEvidence,
} from '@narys/semantic-model/domain/source-evidence';
import {
  AdmissionFields,
  AssociationKinds,
  ExtensionFields,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { ProjectionKeys } from './projection-keys';
import { ProjectionPaging } from './projection-paging';
import { ProjectionScopeError } from './sir-projection';
import { ProjectionContextPolicy } from './projection-context';
import { WorkflowProjectionPremises } from './workflow-projection-premises';
import { InvocationPlacement } from './invocation-placement';
import { ProjectionSqlEffects } from './projection-sql-effects';
import { ProjectionBackendWrites } from './projection-backend-writes';
import { ProjectionBackendPaths } from './projection-backend-paths';
import { ProjectionAuthorization } from './projection-authorization';
import { ProjectionEventBindings } from './projection-event-bindings';
import { ProjectionComponentUses } from './projection-component-uses';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import { ProjectionHttpRelations } from './projection-http-relations';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureFactSet,
  type StructureReadControl,
  type StructureReadResult,
  type VerifiedStructureFacts,
} from './structural-projection-read';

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

type InspectableScene = ProjectionScene | ScopedExactScene;

/** Derives the published assertion and support identifiers from canonical premises. */
class InspectorAssertionKeys {
  public static fact({
    subjectId,
    predicateIri,
    object,
  }: ReadableSirSnapshot['provenance']['facts'][number]): string {
    return InspectorAssertionKeys.#key('assertion', [
      'fact',
      subjectId,
      predicateIri,
      CanonicalIdentity.serialize(object),
    ]);
  }

  public static association(associationId: string): string {
    return InspectorAssertionKeys.#key('assertion', ['association', associationId]);
  }

  public static support(assertionId: string, support: AssertionSupport): string {
    return InspectorAssertionKeys.#key('support', [
      assertionId,
      CanonicalIdentity.serialize(support),
    ]);
  }

  static #key(kind: 'assertion' | 'support', basis: readonly string[]): string {
    return `${kind}:${CanonicalIdentity.sha256(CanonicalIdentity.tuple(basis))}`;
  }
}

/** Returns the requested page of an exact ordered inspector selection. */
class InspectorPaging {
  public static page<Value>(
    entries: readonly Value[],
    { offset, limit }: PageRequest,
  ): Page<Value> {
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
}

// The overview wire contract bounds the coverage and gap lists. The subject list is paged.
const overviewListSize = 64;
const descriptiveNamePredicate = admissionMapping.fields.find(
  ({ path }) => path === AdmissionFields.DescriptiveName,
)?.predicate;
const semanticDescriptionPredicate = admissionMapping.fields.find(
  ({ path }) => path === AdmissionFields.SemanticDescription,
)?.predicate;
const contractInputs = new Set<Association['kind']>([
  AssociationKinds.OperationHasInput,
  AssociationKinds.CallableHasInput,
]);
const contractOutcomes = new Set<Association['kind']>([
  AssociationKinds.OperationHasOutcome,
  AssociationKinds.CallableHasOutcome,
]);

interface InspectorRecordSelection {
  readonly id: string;
  readonly label: string;
  readonly navigation: Node['navigation'];
  readonly node?: Node;
}

/** Identifies the selected record from the issued graph or member page. */
class InspectorSceneSelection {
  public static invocationPlacement(
    scene: InspectableScene,
    records: ReadonlyMap<string, SirRecord>,
    associations: Iterable<Association>,
  ): InvocationPlacement | undefined {
    if (scene.kind !== 'graph' || !InvocationPlacement.supports(scene.request.scope))
      return undefined;
    const visible = new Set(
      scene.nodes.flatMap((node) => (node.identity === 'primary' ? [node.primaryId] : [])),
    );
    return new InvocationPlacement(visible, records, associations);
  }

  public static relationship(
    scene: InspectableScene,
    selection: Selection,
  ): { edge: Edge; port?: Port } {
    if (scene.kind !== 'graph') throw new ProjectionScopeError('Selection requires a graph');
    const port =
      selection.kind === 'port' ? scene.ports.find(({ id }) => id === selection.id) : undefined;
    const edge =
      selection.kind === 'port'
        ? scene.edges.find(
            (candidate) =>
              candidate.kind === 'control-flow' &&
              (candidate.sourcePortId === port?.id || candidate.targetPortId === port?.id),
          )
        : scene.edges.find(({ id }) => id === selection.id);
    if (edge === undefined)
      throw new ProjectionScopeError('Inspector relationship is not in this scene');
    return port === undefined ? { edge } : { edge, port };
  }

  public static record(scene: InspectableScene, selection: Selection): InspectorRecordSelection {
    if (selection.kind === 'node') {
      const node =
        scene.kind === 'graph' ? scene.nodes.find(({ id }) => id === selection.id) : undefined;
      if (node === undefined) throw new ProjectionScopeError('Inspector node is not in this scene');
      return {
        id: node.identity === 'primary' ? node.primaryId : node.canonicalId,
        label: node.label,
        navigation: node.navigation,
        node,
      };
    }
    const member =
      selection.kind === 'member' && scene.kind === 'member-list'
        ? scene.page.entries.find(({ recordId }) => recordId === selection.id)
        : undefined;
    if (member === undefined)
      throw new ProjectionScopeError('Inspector member is not in this page');
    return { id: member.recordId, label: member.label, navigation: member.navigation };
  }
}

/** Resolves the canonical record citations shared by the reader and the inspector. */
class InspectorRecordEvidence {
  public static ids(
    record: SirRecord,
    read: (id: string) => SirRecord,
    options?: {
      readonly includeTable: boolean;
      readonly allows?: (id: RecordId<typeof RecordKinds.SourceSpan>) => boolean;
      readonly filterByContext?: boolean;
    },
  ): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    if (record.kind === RecordKinds.BackendSqlBridge.WriteClaim) {
      const includeTable = options?.includeTable ?? true;
      return [
        ...new Set([
          ...(includeTable ? record.evidenceIds : []),
          ...ProjectionBackendWrites.evidenceIds(record, includeTable),
        ]),
      ]
        .filter((id) => options?.allows?.(id) ?? true)
        .sort();
    }
    if (record.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment)
      return ProjectionAuthorization.evidenceIds(record).filter(
        (id) => options?.allows?.(id) ?? true,
      );
    if (
      record.kind === RecordKinds.NextjsAppRouter.ComponentUse ||
      record.kind === RecordKinds.Frontend.EventHandlerBinding ||
      options?.filterByContext
    )
      return record.evidenceIds.filter((id) => options?.allows?.(id) ?? true).sort();
    if (record.kind !== RecordKinds.FrontendBackendBridge.ReceiverAssessment)
      return record.evidenceIds.toSorted();
    const request = record.extensions;
    return [
      ...new Set([
        ...record.evidenceIds,
        ...(request?.[ExtensionFields.FrontendBackendBridge.RequestEvidence] ?? []),
        ...(request?.[ExtensionFields.FrontendBackendBridge.ApplicationContextEvidence] ?? []),
        ...(request?.[ExtensionFields.FrontendBackendBridge.ReceivingOperationEvidence] ?? []),
        ...[...this.browserPaths(record, read)].flatMap((path) => path.evidenceIds),
      ]),
    ].sort();
  }

  public static *browserPaths(
    receiver: Record_frontend_backend_bridge_ReceiverAssessment,
    read: (id: string) => SirRecord,
  ): Iterable<Record_BehaviorPath> {
    let id: RecordId<typeof RecordKinds.BehaviorPath> | undefined =
      receiver.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0];
    const visited = new Set<string>();
    while (id !== undefined) {
      const path = read(id);
      if (path.kind !== RecordKinds.BehaviorPath || visited.has(id))
        throw new ProjectionScopeError('Invalid selected browser path');
      visited.add(id);
      yield path;
      id = path.nextPathId;
    }
  }
}

/** Holds the complete canonical inputs for an exact issued inspector request. */
export class VerifiedStructureSelection {
  private constructor(
    readonly projection: VerifiedStructureFacts,
    readonly scene: InspectableScene,
    readonly request: ProjectionInspectionRequest,
    readonly support: StructureFactSet,
    readonly cursor: string | undefined,
  ) {}

  /** Checks the issued selection before acquiring its bounded support and citations. */
  public static async collect(
    reader: StructureFactsReader,
    projection: VerifiedStructureFacts,
    scene: InspectableScene,
    request: ProjectionInspectionRequest,
    control: StructureReadControl,
    cursor?: string,
  ): Promise<StructureReadResult<VerifiedStructureSelection>> {
    try {
      if (
        reader.snapshot.snapshotId !== projection.snapshot.snapshotId ||
        request.snapshotId !== projection.snapshot.snapshotId ||
        request.sceneId !== scene.sceneId ||
        request.schemaVersion !== scene.schemaVersion ||
        !projection.accepts(scene.request)
      )
        return { kind: 'failed', reason: 'invalid-selection' };

      const closure = new StructureClosure(reader, control);
      const records = new Set<RecordId>();
      const associations = new Set<Association['id']>();
      const implementationSubjects = new Set<RecordId>();
      const sourceProofAssociations = new Set<Association['id']>();
      let filterByContext = false;
      if (request.selection.kind === 'edge' || request.selection.kind === 'port') {
        const { edge } = InspectorSceneSelection.relationship(scene, request.selection);
        filterByContext =
          edge.kind === 'relation' &&
          (edge.family === 'framework-reference' ||
            edge.family === 'authorization' ||
            edge.family === 'event-binding');
        if (edge.kind === 'control-flow') {
          records.add(CanonicalIdentity.decodeRecordId(edge.transitionId));
          const { guardId, cleanup } = edge.qualifier;
          if (guardId !== undefined) records.add(CanonicalIdentity.decodeRecordId(guardId));
          if (cleanup !== undefined)
            records.add(CanonicalIdentity.decodeRecordId(cleanup.boundaryId));
        } else {
          let known: ReadonlyMap<string, SirRecord> | undefined;
          let placements: InvocationPlacement | undefined;
          for (const { witness, qualifierIds, targetId } of edge.contributions) {
            if (witness.kind === 'association') {
              const id = VerifiedStructureSelection.#associationId(
                projection,
                witness.associationId,
              );
              associations.add(id);
              if (
                request.section === 'overview' &&
                witness.associationKind === AssociationKinds.ImplementedBy
              ) {
                const link = projection.facts.associations.find((candidate) => candidate.id === id);
                if (link?.kind !== AssociationKinds.ImplementedBy)
                  throw new StructureReadError('unavailable');
                implementationSubjects.add(link.sourceId);
              }
              if (
                scene.schemaVersion === scopedProjectionVersion &&
                ProjectionRelations.isWorkImplementation(witness.associationKind)
              ) {
                sourceProofAssociations.add(id);
                const link = projection.facts.associations.find((candidate) => candidate.id === id);
                if (link === undefined) throw new StructureReadError('unavailable');
                known ??= new Map(projection.facts.records.map((record) => [record.id, record]));
                for (const key of [link.sourceId, link.targetId]) {
                  const endpoint = known.get(key);
                  if (endpoint === undefined) throw new StructureReadError('unavailable');
                  records.add(endpoint.id);
                  for (const span of endpoint.evidenceIds) records.add(span);
                }
                const assertion = projection.facts.provenance.associations.find(
                  ({ associationId }) => associationId === id,
                );
                for (const { evidenceIds } of assertion?.supports ?? []) {
                  for (const span of evidenceIds) records.add(span);
                }
              }
            } else if (
              witness.kind === 'binding' &&
              scene.schemaVersion === scopedProjectionVersion
            ) {
              known ??= new Map(projection.facts.records.map((record) => [record.id, record]));
              const call = known.get(witness.callSiteId);
              if (call?.kind !== RecordKinds.CallSite || call.callerId === undefined)
                return { kind: 'failed', reason: 'invalid-selection' };
              const path = ProjectionRelations.callPath(call, known);
              if (path === undefined) return { kind: 'failed', reason: 'invalid-selection' };
              for (const { id } of path) records.add(id);
              for (const id of [
                call.id,
                call.callerId,
                witness.writtenReferenceId,
                ...witness.bindingIds,
              ])
                records.add(CanonicalIdentity.decodeRecordId(id));
              if (InvocationPlacement.supports(scene.request.scope)) {
                if (placements === undefined) {
                  const eligible = ProjectionContextPolicy.resolve(
                    scene.request.scope.context,
                    projection.contexts,
                  ).knowledge(projection.facts).facts;
                  placements = InspectorSceneSelection.invocationPlacement(
                    scene,
                    new Map(eligible.records.map((record) => [record.id, record])),
                    eligible.associations,
                  );
                }
                for (const id of [
                  ...(placements?.premises(call.callerId) ?? []),
                  ...(placements?.premises(targetId) ?? []),
                ]) {
                  const record = known.get(id);
                  if (record !== undefined) records.add(record.id);
                  else associations.add(VerifiedStructureSelection.#associationId(projection, id));
                }
              }
            } else if (
              witness.kind === 'qualified' &&
              witness.recordKind === RecordKinds.WorkflowTransition
            ) {
              const details = await closure.workflowDetails([
                CanonicalIdentity.decodeRecordId(witness.recordId),
              ]);
              for (const { id } of details) records.add(id);
              for (const { id } of closure.associations.values()) associations.add(id);
            } else if (
              witness.kind === 'qualified' &&
              (witness.recordKind === RecordKinds.ModuleReferenceResolution ||
                witness.recordKind === RecordKinds.SqlDatabase.StatementEffect ||
                witness.recordKind === RecordKinds.BackendSqlBridge.WriteClaim ||
                witness.recordKind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment ||
                witness.recordKind === RecordKinds.NextjsAppRouter.ComponentUse ||
                witness.recordKind === RecordKinds.Frontend.EventHandlerBinding ||
                witness.recordKind === RecordKinds.FrontendBackendBridge.ReceiverAssessment) &&
              scene.schemaVersion === scopedProjectionVersion
            ) {
              records.add(CanonicalIdentity.decodeRecordId(witness.recordId));
              known ??= new Map(projection.facts.records.map((record) => [record.id, record]));
              for (const id of witness.orderedWitness) {
                const record = known.get(id);
                if (record !== undefined) records.add(record.id);
                else {
                  const association = VerifiedStructureSelection.#associationId(projection, id);
                  associations.add(association);
                  if (witness.recordKind === RecordKinds.Frontend.EventHandlerBinding)
                    sourceProofAssociations.add(association);
                }
              }
            } else {
              return { kind: 'failed', reason: 'invalid-selection' };
            }
            for (const qualifier of qualifierIds)
              records.add(CanonicalIdentity.decodeRecordId(qualifier));
          }
          for (const { witness, targetId } of edge.contributions) {
            if (witness.kind === 'binding') records.add(CanonicalIdentity.decodeRecordId(targetId));
          }
        }
      } else {
        const selected = InspectorSceneSelection.record(scene, request.selection);
        const id = CanonicalIdentity.decodeRecordId(selected.id);
        const subject = projection.facts.records.find((record) => record.id === id);
        if (subject === undefined) return { kind: 'failed', reason: 'unavailable' };
        records.add(id);
        if (selected.node?.identity === 'primary') {
          for (const contributor of selected.node.contributingRecordIds)
            records.add(CanonicalIdentity.decodeRecordId(contributor));
          for (const witness of selected.node.membershipSupportIds) {
            if (projection.facts.records.some((record) => record.id === witness)) {
              records.add(CanonicalIdentity.decodeRecordId(witness));
            } else {
              associations.add(VerifiedStructureSelection.#associationId(projection, witness));
            }
          }
        } else {
          const roles = await reader.roles([id]);
          closure.add(roles);
          for (const role of roles) records.add(role.id);
        }
        for (const action of selected.navigation) {
          if (action.kind === 'open-focus' && action.lens === 'summary')
            records.add(CanonicalIdentity.decodeRecordId(action.anchorId));
        }
        await VerifiedStructureSelection.#addDetailPremises(
          reader,
          closure,
          subject,
          records,
          associations,
        );
      }

      const coverage = await reader.coverage(
        [...new Set([...records, ...implementationSubjects])].sort(),
      );
      const implementationGaps = new Set<RecordId>();
      for (const entry of coverage) {
        const gaps = records.has(entry.subjectId) ? records : implementationGaps;
        for (const gap of entry.gapIds) gaps.add(gap);
      }
      await closure.load([...records, ...implementationGaps]);
      const includeTable = request.selection.kind === 'edge' || request.selection.kind === 'port';
      const citationSubjects = new Set(records);
      if (
        (request.section === 'source' || request.section === 'evidence') &&
        request.citation.kind === 'record'
      ) {
        const id = CanonicalIdentity.decodeRecordId(request.citation.recordId);
        if (!records.has(id)) throw new ProjectionScopeError('Record is absent from the selection');
        const claim = closure.record(id);
        if (
          filterByContext ||
          claim.kind === RecordKinds.BackendSqlBridge.WriteClaim ||
          claim.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment ||
          claim.kind === RecordKinds.Frontend.EventHandlerBinding ||
          claim.kind === RecordKinds.NextjsAppRouter.ComponentUse
        ) {
          const spans = InspectorRecordEvidence.ids(claim, (key) => closure.record(key), {
            includeTable,
            filterByContext,
          });
          await closure.load(spans);
          for (const span of spans) citationSubjects.add(span);
        }
      }
      const provenance = await reader.provenance({
        subjectIds: [...citationSubjects].sort(),
        associationIds: [...associations].sort(),
      });
      if (request.section === 'source' || request.section === 'evidence') {
        const policy =
          scene.schemaVersion === scopedProjectionVersion
            ? ProjectionContextPolicy.resolve(scene.request.scope.context, projection.contexts)
            : undefined;
        const spans = VerifiedStructureSelection.#citationSpans(
          request.citation,
          records,
          closure,
          provenance,
          includeTable,
          filterByContext,
          { policy, sourceProofAssociations },
        );
        const ids =
          request.section === 'source'
            ? spans.filter((id) => id === request.evidenceId)
            : InspectorPaging.page(spans, request.page).entries;
        if (request.section === 'source' && ids.length === 0)
          throw new ProjectionScopeError('Source is absent from the selected citation');
        const locations = await closure.load(ids);
        await closure.load(
          locations.flatMap((location) =>
            location.kind === RecordKinds.SourceSpan ? [location.revisionId] : [],
          ),
        );
      }
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const support: StructureFactSet = {
        records: [...closure.records.values()],
        associations: [...closure.associations.values()],
        coverage,
        provenance,
      };
      return {
        kind: 'ready',
        value: new VerifiedStructureSelection(
          projection,
          scene,
          structuredClone(request),
          support,
          cursor,
        ),
      };
    } catch (error) {
      if (error instanceof ProjectionScopeError)
        return { kind: 'failed', reason: 'invalid-selection' };
      if (error instanceof StructureReadError) return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  static #citationSpans(
    citation: Citation,
    records: ReadonlySet<RecordId>,
    closure: StructureClosure,
    provenance: ReadableSirSnapshot['provenance'],
    includeTable: boolean,
    filterByContext: boolean,
    proof: {
      readonly policy: ProjectionContextPolicy | undefined;
      readonly sourceProofAssociations: ReadonlySet<Association['id']>;
    },
  ): readonly RecordId[] {
    const { policy, sourceProofAssociations } = proof;
    const availableSources = (context: ProjectionContextPolicy) =>
      new Set(
        context
          .knowledge({
            records: [...closure.records.values()],
            associations: [],
            coverage: [],
            provenance,
          })
          .facts.records.flatMap((record) =>
            record.kind === RecordKinds.SourceSpan ? [record.id] : [],
          ),
      );
    if (citation.kind === 'record') {
      const id = CanonicalIdentity.decodeRecordId(citation.recordId);
      if (!records.has(id)) throw new ProjectionScopeError('Record is absent from the selection');
      const record = closure.record(id);
      if (
        (!filterByContext &&
          record.kind !== RecordKinds.BackendSqlBridge.WriteClaim &&
          record.kind !== RecordKinds.AuthBackendBridge.AuthHandoffAssessment &&
          record.kind !== RecordKinds.Frontend.EventHandlerBinding &&
          record.kind !== RecordKinds.NextjsAppRouter.ComponentUse) ||
        policy === undefined
      )
        return InspectorRecordEvidence.ids(record, (key) => closure.record(key));
      const allowed = availableSources(policy);
      return InspectorRecordEvidence.ids(record, (key) => closure.record(key), {
        includeTable,
        filterByContext,
        allows: (span) => allowed.has(span),
      });
    }
    const { assertionId, supportId } = citation;
    const assertion =
      provenance.facts.find((fact) => InspectorAssertionKeys.fact(fact) === assertionId) ??
      provenance.associations.find(
        (entry) => InspectorAssertionKeys.association(entry.associationId) === assertionId,
      );
    if (assertion === undefined)
      throw new ProjectionScopeError('Assertion is absent from the selection');
    let applicable = policy?.supports(assertion.supports) ?? assertion.supports;
    if (
      policy !== undefined &&
      'associationId' in assertion &&
      sourceProofAssociations.has(assertion.associationId)
    ) {
      const allowed = availableSources(policy);
      applicable = ProjectionRelations.sourceBackedSupports(applicable, (id) => allowed.has(id));
    }
    const support = applicable.find(
      (entry) => InspectorAssertionKeys.support(assertionId, entry) === supportId,
    );
    if (support === undefined)
      throw new ProjectionScopeError('Support is absent from the selected assertion');
    return support.evidenceIds.toSorted();
  }

  static #associationId(projection: VerifiedStructureFacts, id: string): Association['id'] {
    const relation = projection.facts.associations.find((candidate) => candidate.id === id);
    if (relation === undefined) throw new StructureReadError('unavailable');
    return relation.id;
  }

  static async #addDetailPremises(
    reader: StructureFactsReader,
    closure: StructureClosure,
    subject: SirRecord,
    records: Set<RecordId>,
    associations: Set<Association['id']>,
  ): Promise<void> {
    if (
      subject.kind === RecordKinds.WorkflowDefinition ||
      subject.kind === RecordKinds.WorkflowStep
    ) {
      for (const { id } of await closure.workflowDetails([subject.id])) records.add(id);
    }
    if (subject.kind === RecordKinds.CallSite) {
      records.add(subject.targetReferenceId);
      for (const id of subject.applicableBindingIds) records.add(id);
      if (subject.placement?.kind === 'child') {
        const [parent] = await closure.load([subject.placement.parentId]);
        if (parent?.kind === RecordKinds.Await) records.add(parent.id);
      }
    }
    if (subject.kind !== RecordKinds.Callable && subject.kind !== RecordKinds.Operation) return;
    const contract = await closure.relations(
      'out',
      [subject.id],
      [...contractInputs, ...contractOutcomes, AssociationKinds.ImplementedBy],
    );
    for (const relation of contract) {
      records.add(relation.targetId);
      associations.add(relation.id);
    }
    if (subject.kind !== RecordKinds.Callable) return;
    const roots = await reader.callableRoots([subject.id]);
    closure.add(roots);
    for (const root of roots) records.add(root.id);
  }
}

/** Resolves inspector content solely from a trusted projection selection and its pinned snapshot. */
export class SirInspector {
  /** Pages the complete interactions of a directed relationship from the exact issued graph. */
  public static contributionPage(
    scene: ScopedExactScene,
    request: ScopedContributionPageRequest,
    entries: readonly ScopedContributionEntry[],
  ): ScopedContributionPageResponse {
    const edge = InspectorSceneSelection.relationship(scene, request.selection).edge;
    if (
      edge.kind !== 'relation' ||
      request.sceneId !== scene.sceneId ||
      request.snapshotId !== scene.request.scope.snapshotId ||
      entries.length === 0 ||
      (scene.kind === 'graph' &&
        (scene.relationshipExtents?.find(({ edgeId }) => edgeId === edge.id)?.totalKnown ??
          edge.contributions.length) !== entries.length)
    )
      throw new ProjectionScopeError('Contributions do not match the issued relationship');
    const { page, ...binding } = request;
    return {
      ...binding,
      page: InspectorPaging.page(entries, page),
      scopeId: scene.scopeId,
      context: scene.request.scope.context,
      sourceStatus: scene.sourceStatus,
    };
  }

  readonly #snapshot: StructureFactSet &
    Pick<ReadableSirSnapshot, 'snapshotId' | 'sourceRevisionId'>;
  readonly #scene: InspectableScene;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #associations: ReadonlyMap<string, Association>;
  readonly #excludedDeclarations: ReadonlySet<string> | undefined;
  readonly #scopedRequest: ProjectionInspectionRequest | undefined;
  readonly #evidence: PinnedEvidence;
  readonly #manifest:
    ((set: Extract<RecordSet, { kind: 'manifest' }>) => readonly string[]) | undefined;

  public constructor(
    input: ReadableSirSnapshot | VerifiedStructureSelection,
    scene: InspectableScene,
    evidence: PinnedEvidence,
    manifest?: (set: Extract<RecordSet, { kind: 'manifest' }>) => readonly string[],
  ) {
    this.#evidence = evidence;
    this.#manifest = manifest;

    const snapshot =
      input instanceof VerifiedStructureSelection
        ? {
            ...input.projection.snapshot,
            ...input.support,
            records: this.#combine(input.projection.facts.records, input.support.records),
            associations: this.#combine(
              input.projection.facts.associations,
              input.support.associations,
            ),
          }
        : input;
    const cursor = input instanceof VerifiedStructureSelection ? input.cursor : undefined;
    if (
      scene.request.scope.snapshotId !== snapshot.snapshotId ||
      scene.scopeId !== ProjectionKeys.scope(scene.request.scope) ||
      scene.sceneId !==
        ProjectionKeys.scene(
          scene.scopeId,
          cursor === undefined ? scene.request : { ...scene.request, cursor },
        )
    ) {
      throw new ProjectionScopeError('Inspector scene does not identify this snapshot and scope');
    }
    const applicable =
      scene.schemaVersion === scopedProjectionVersion
        ? ProjectionContextPolicy.resolve(
            scene.request.scope.context,
            input instanceof VerifiedStructureSelection
              ? input.projection.contexts
              : input.contexts,
          ).knowledge(snapshot)
        : undefined;
    this.#excludedDeclarations = ProjectionBackendPaths.excludedDeclarations(
      snapshot.records,
      applicable?.excludedRecords,
    );
    this.#snapshot = structuredClone({ ...snapshot, ...applicable?.facts });
    this.#scene = structuredClone(scene);
    this.#scopedRequest = input instanceof VerifiedStructureSelection ? input.request : undefined;
    this.#records = new Map(this.#snapshot.records.map((record) => [record.id, record]));
    this.#associations = new Map(
      this.#snapshot.associations.map((association) => [association.id, association]),
    );
  }

  /** Uses the existing inspector and evidence checks for a verified selection. */
  public static forStructure(
    selection: VerifiedStructureSelection,
    evidence: PinnedEvidence,
    manifest?: (set: Extract<RecordSet, { kind: 'manifest' }>) => readonly string[],
  ): SirInspector {
    return new SirInspector(selection, selection.scene, evidence, manifest);
  }

  /** Returns selection-bound canonical evidence without granting access to arbitrary record IDs. */
  public inspect<Version extends ProjectionTransportVersion>(
    request: ProjectionInspectionRequest<Version>,
    onInterpretation?: (interpretation: SelectedInterpretation) => void,
  ): ProjectionInspectionResponse<Version> {
    return structuredClone(this.#answer(request, onInterpretation));
  }

  /** Resolves the exact authorized location without issuing a source-provider read. */
  public locate(
    request: Extract<ProjectionInspectionRequest, { section: 'source' }>,
  ): EvidenceLocation {
    this.#verifyBinding(request);
    const selection = this.#select(request.selection);
    if (
      !this.#citations(selection, this.#assertions(selection), request.citation).includes(
        request.evidenceId,
      )
    ) {
      throw new ProjectionScopeError('Source is absent from the selected citation');
    }
    return this.#location(request.evidenceId);
  }

  #answer<Version extends ProjectionTransportVersion>(
    request: ProjectionInspectionRequest<Version>,
    onInterpretation: ((interpretation: SelectedInterpretation) => void) | undefined,
  ): ProjectionInspectionResponse<Version> {
    this.#verifyBinding(request);
    const binding: Omit<ResponseBinding, 'schemaVersion'> & { readonly schemaVersion: Version } = {
      schemaVersion: request.schemaVersion,
      snapshotId: request.snapshotId,
      sceneId: request.sceneId,
      selection: request.selection,
      scopeId: this.#scene.scopeId,
      context: this.#scene.request.scope.context,
      sourceStatus: this.#scene.sourceStatus,
    };
    const selection = this.#select(request.selection);
    const assertions = this.#assertions(selection);
    switch (request.section) {
      case 'overview': {
        onInterpretation?.(this.#interpretation(selection, assertions));
        const unresolvedWrites =
          request.schemaVersion === scopedProjectionVersion
            ? this.#unresolvedWrites(selection)
            : [];
        const authorization =
          request.schemaVersion === scopedProjectionVersion
            ? this.#authorizationCases(selection)
            : [];
        return {
          ...binding,
          section: 'overview',
          data: {
            ...this.#overview(selection, assertions.length),
            ...(unresolvedWrites.length > 0 ? { unresolvedWrites } : {}),
            ...(authorization.length > 0 ? { authorization } : {}),
          },
        };
      }
      case 'members':
        return {
          ...binding,
          section: 'members',
          page: InspectorPaging.page(
            selection.members.map((id) => this.#brief(id)),
            request.page,
          ),
        };
      case 'subjects': {
        const subjects: Subject[] = [
          ...[...selection.records]
            .sort()
            .map((id) => ({ kind: 'record' as const, record: this.#brief(id) })),
          ...[...selection.associations]
            .sort()
            .map((id) => ({ kind: 'association' as const, association: this.#association(id) })),
        ];
        return {
          ...binding,
          section: 'subjects',
          page: InspectorPaging.page(subjects, request.page),
        };
      }
      case 'assertions':
        return {
          ...binding,
          section: 'assertions',
          page: InspectorPaging.page(
            assertions.map((entry) => entry.entry),
            request.page,
          ),
        };
      case 'supports': {
        const selected = this.#assertion(assertions, request.assertionId);
        return {
          ...binding,
          section: 'supports',
          assertionId: request.assertionId,
          page: InspectorPaging.page(
            this.#supports(selected).map((support) => support.entry),
            request.page,
          ),
        };
      }
      case 'evidence': {
        const page = InspectorPaging.page(
          this.#citations(selection, assertions, request.citation),
          request.page,
        );
        return {
          ...binding,
          section: 'evidence',
          citation: request.citation,
          page: { ...page, entries: page.entries.map((id) => this.#location(id)) },
        };
      }
      case 'source': {
        const citations = this.#citations(selection, assertions, request.citation);
        if (!citations.includes(request.evidenceId))
          throw new ProjectionScopeError('Source is absent from the selected citation');
        return {
          ...binding,
          section: 'source',
          citation: request.citation,
          data: this.#source(request.evidenceId),
        };
      }
    }
  }

  #interpretation(
    selection: SelectionKnowledge,
    assertions: readonly SupportedAssertion[],
  ): SelectedInterpretation {
    const subject = selection.subject;
    if (subject === undefined) return { interpretedLabel: false };
    const codexRuns = new Set(
      this.#snapshot.provenance.runs.flatMap(({ id, producer }) =>
        producer === 'codex' ? [id] : [],
      ),
    );
    let interpretedLabel = false;
    let descriptionAssertionId: string | undefined;
    for (const { entry, supports } of assertions) {
      if (
        entry.kind !== 'fact' ||
        entry.subjectId !== subject.id ||
        entry.object.kind !== 'literal' ||
        (entry.predicateIri !== descriptiveNamePredicate &&
          entry.predicateIri !== semanticDescriptionPredicate) ||
        supports.length === 0 ||
        !supports.every(({ runId, basis }) => basis !== 'deterministic' && codexRuns.has(runId))
      )
        continue;
      if (entry.predicateIri === descriptiveNamePredicate && entry.object.value === selection.label)
        interpretedLabel = true;
      if (entry.predicateIri === semanticDescriptionPredicate) descriptionAssertionId = entry.id;
    }
    return {
      interpretedLabel,
      ...(descriptionAssertionId === undefined ? {} : { descriptionAssertionId }),
    };
  }

  #verifyBinding(request: ProjectionInspectionRequest): void {
    if (
      request.snapshotId !== this.#snapshot.snapshotId ||
      request.sceneId !== this.#scene.sceneId ||
      request.schemaVersion !== this.#scene.schemaVersion ||
      (this.#scopedRequest !== undefined &&
        CanonicalIdentity.serialize(request, 'preserve') !==
          CanonicalIdentity.serialize(this.#scopedRequest, 'preserve'))
    )
      throw new ProjectionScopeError('Inspector selection does not match the scene');
  }

  #select(selection: Selection): SelectionKnowledge {
    let selected: SelectionKnowledge;
    if (selection.kind === 'node' || selection.kind === 'member') {
      const { id, label, navigation, node } = InspectorSceneSelection.record(
        this.#scene,
        selection,
      );
      selected = this.#selectRecord(id, label, navigation, node);
    } else if (selection.kind === 'edge' || selection.kind === 'port') {
      selected = this.#selectRelationship(selection);
    } else throw new ProjectionScopeError('Selection is unavailable in this scene');
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.AnalysisGap && selected.records.has(record.subjectId))
        selected.records.add(record.id);
    }
    return selected;
  }

  #selectRecord(
    id: string,
    label: string,
    navigation: Overview['navigation'],
    node?: Node,
  ): SelectionKnowledge {
    const subject = this.#record(id);
    const records = new Set([id]);
    const associations = new Set<string>();
    let members: readonly string[] = [];
    let roles: Overview['roles'];
    if (node?.identity === 'primary') {
      const represented =
        node.represented.kind === 'inline'
          ? node.represented.ids
          : this.#manifest?.(node.represented);
      if (represented === undefined)
        throw new ProjectionScopeError('Selection requires a member manifest');
      members = represented.filter((member) => member !== id).toSorted();
      roles = node.roles;
      for (const contributor of node.contributingRecordIds)
        records.add(this.#record(contributor).id);
      for (const witness of node.membershipSupportIds) {
        if (this.#records.has(witness)) records.add(witness);
        else associations.add(this.#association(witness).id);
      }
    } else {
      roles = this.#snapshot.records
        .flatMap((record) =>
          record.kind === RecordKinds.SemanticRoleClaim && record.subjectId === id
            ? [{ claimId: record.id, roleIri: record.roleIri, basis: record.basis }]
            : [],
        )
        .sort((a, b) => this.#compare(a.roleIri, b.roleIri) || this.#compare(a.claimId, b.claimId));
    }
    for (const role of roles) {
      const claim = this.#record(role.claimId);
      if (
        claim.kind !== RecordKinds.SemanticRoleClaim ||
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
      const group = this.#record(action.anchorId);
      if (group.kind !== RecordKinds.BehaviorGroup || group.regionId !== id)
        throw new ProjectionScopeError('Summary navigation does not match the selected region');
      records.add(group.id);
    }
    if (subject.kind === RecordKinds.BehaviorGroup) members = [...subject.memberIds].sort();
    const detail = this.#detail(subject, records, associations);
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

  #detail(record: SirRecord, records: Set<string>, associations: Set<string>): Detail {
    if (record.kind === RecordKinds.CallSite) {
      const written = this.#record(record.targetReferenceId);
      if (written.kind !== RecordKinds.WrittenCallTargetReference)
        throw new ProjectionScopeError('Invocation lacks a written callable reference');
      records.add(written.id);
      const bindings = record.applicableBindingIds.flatMap((id) => {
        const binding = this.#records.get(id);
        if (binding === undefined && this.#scene.schemaVersion === scopedProjectionVersion)
          return [];
        if (binding?.kind !== RecordKinds.TargetBinding || binding.referenceId !== written.id)
          throw new ProjectionScopeError('Invocation binding belongs to a different reference');
        if (
          binding.contextId !== undefined &&
          this.#scene.schemaVersion !== scopedProjectionVersion
        )
          return [];
        records.add(id);
        return [{ bindingId: id, callableId: binding.callableId, level: binding.bindingLevel }];
      });
      if (
        record.placement?.kind === 'child' &&
        this.#record(record.placement.parentId).kind === RecordKinds.Await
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
    if (record.kind === RecordKinds.Operation || record.kind === RecordKinds.Callable) {
      const inputs: RecordBrief[] = [],
        outcomes: RecordBrief[] = [],
        implementations: RecordBrief[] = [];
      for (const association of this.#associations.values()) {
        if (association.sourceId !== record.id) continue;
        const kind = association.kind;
        const destination = contractInputs.has(kind)
          ? inputs
          : contractOutcomes.has(kind)
            ? outcomes
            : kind === AssociationKinds.ImplementedBy
              ? implementations
              : undefined;
        if (destination === undefined) continue;
        destination.push(this.#brief(association.targetId));
        records.add(association.targetId);
        associations.add(association.id);
      }
      const body =
        record.kind === RecordKinds.Callable
          ? this.#snapshot.records.find(
              (candidate) =>
                'placement' in candidate &&
                candidate.placement?.kind === 'root' &&
                candidate.ownerId === record.id,
            )
          : undefined;
      if (body !== undefined) records.add(body.id);
      return {
        kind: 'contract',
        inputs: this.#sort(inputs),
        outcomes: this.#sort(outcomes),
        implementations: this.#sort(implementations),
        ...(body === undefined ? {} : { bodyId: body.id }),
      };
    }
    if (record.kind === RecordKinds.BehaviorGroup)
      return {
        kind: 'summary',
        basis: record.basis,
        memberCount: record.memberIds.length,
        internalReachability: 'not-projected',
      };
    if (record.kind === RecordKinds.WorkflowDefinition) {
      for (const id of record.entryStepIds) records.add(this.#record(id).id);
      return {
        kind: 'workflow',
        objective: record.semanticDescription,
        entryStepIds: record.entryStepIds,
      };
    }
    if (record.kind === RecordKinds.WorkflowStep) {
      records.add(this.#record(record.workflowId).id);
      records.add(this.#record(record.participantId).id);
      return {
        kind: 'workflow-participation',
        workflowId: record.workflowId,
        participant: this.#brief(record.participantId),
        occurrenceEvidenceId: record.occurrenceSpanId,
        ...(record.outcomeSpanId === undefined ? {} : { outcomeEvidenceId: record.outcomeSpanId }),
      };
    }
    return { kind: 'record' };
  }

  #selectRelationship(selection: Selection): SelectionKnowledge {
    const { edge, port } = InspectorSceneSelection.relationship(this.#scene, selection);
    const records = new Set<string>();
    const associations = new Set<string>();
    const detail =
      edge.kind === 'control-flow'
        ? this.#flowDetail(edge, records, port)
        : this.#relationDetail(edge, records, associations);
    const label =
      edge.kind === 'control-flow'
        ? (this.#record(edge.transitionId).descriptiveName ?? edge.qualifier.transitionKind)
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

  #flowDetail(
    edge: Extract<Edge, { kind: 'control-flow' }>,
    records: Set<string>,
    port?: Port,
  ): Detail {
    const transition = this.#record(edge.transitionId);
    if (
      transition.kind !== RecordKinds.ControlFlowTransition ||
      transition.ownerId !== edge.ownerId
    ) {
      throw new ProjectionScopeError('Selected edge has no matching canonical flow');
    }
    const { sourceId, targetId, guardId, cleanup } = transition;
    const { qualifier } = edge;
    if (
      qualifier.transitionKind !== transition.transitionKind ||
      qualifier.guardId !== guardId ||
      qualifier.caseExpression !== transition.caseExpression ||
      qualifier.contextId !== transition.contextId ||
      qualifier.cleanup?.boundaryId !== cleanup?.boundaryId ||
      qualifier.cleanup?.completionKind !== cleanup?.completionKind ||
      qualifier.cleanup?.token !== cleanup?.token
    ) {
      throw new ProjectionScopeError('Selected edge qualifiers do not match canonical flow');
    }
    if (
      this.#graph().ports.find((entry) => entry.id === edge.sourcePortId)?.endpointId !==
        sourceId ||
      this.#graph().ports.find((entry) => entry.id === edge.targetPortId)?.endpointId !== targetId
    ) {
      throw new ProjectionScopeError('Selected edge endpoints do not match canonical flow');
    }
    records.add(transition.id);
    let guardExpression: string | undefined;
    if (guardId !== undefined) {
      const guard = this.#record(guardId);
      if (guard.kind !== RecordKinds.GuardCondition)
        throw new ProjectionScopeError('Selected edge requires a canonical guard');
      records.add(guard.id);
      guardExpression = guard.guardExpression;
    }
    if (cleanup !== undefined) records.add(this.#record(cleanup.boundaryId).id);
    return {
      kind: 'control-flow',
      transitionId: transition.id,
      source: this.#brief(sourceId),
      target: this.#brief(targetId),
      ownerId: edge.ownerId,
      qualifier: edge.qualifier,
      scopeRelation: edge.scopeRelation,
      ...(guardExpression === undefined ? {} : { guardExpression }),
      ...(port === undefined ? {} : { selectedPort: port }),
    };
  }

  #relationDetail(
    edge: Extract<Edge, { kind: 'relation' }>,
    records: Set<string>,
    associations: Set<string>,
  ): Detail {
    const progression: WorkflowProgressionDetail[] = [];
    let knowledge: RelationshipKnowledge | undefined;
    let requests: ProjectionHttpRelations | undefined;
    let writes: ProjectionBackendWrites | undefined;
    let authorization: ProjectionAuthorization | undefined;
    let eventBindings: ProjectionEventBindings | undefined;
    let placements: InvocationPlacement | undefined;
    for (const contribution of edge.contributions) {
      const witness = contribution.witness;
      if (witness.kind === 'qualified' && witness.recordKind === RecordKinds.WorkflowTransition) {
        progression.push(this.#progression(contribution, witness, records, associations));
        continue;
      }
      if (witness.kind === 'binding' && this.#scene.schemaVersion === scopedProjectionVersion) {
        knowledge ??= ProjectionRelations.knowledge(
          this.#records,
          this.#snapshot.provenance.facts,
          this.#snapshot.provenance.associations,
        );
        placements ??= InspectorSceneSelection.invocationPlacement(
          this.#scene,
          this.#records,
          this.#snapshot.associations,
        );
        this.#invocationContribution(
          edge,
          contribution,
          knowledge,
          records,
          associations,
          placements,
        );
        continue;
      }
      if (
        witness.kind === 'qualified' &&
        witness.recordKind === RecordKinds.Frontend.EventHandlerBinding &&
        edge.family === 'event-binding' &&
        this.#scene.schemaVersion === scopedProjectionVersion
      ) {
        knowledge ??= ProjectionRelations.knowledge(
          this.#records,
          this.#snapshot.provenance.facts,
          this.#snapshot.provenance.associations,
        );
        eventBindings ??= new ProjectionEventBindings(knowledge, this.#snapshot.associations);
        const record = this.#record(witness.recordId);
        const members = new Set(
          this.#graph().nodes.flatMap((node) =>
            node.identity === 'primary' ? [node.primaryId] : [],
          ),
        );
        const encoded = CanonicalIdentity.serialize(contribution, 'preserve');
        const matches =
          record.kind === RecordKinds.Frontend.EventHandlerBinding &&
          [
            ...eventBindings.forBinding(record, members, (source, target) =>
              !members.has(source) ? 'incoming' : members.has(target) ? 'internal' : 'outgoing',
            ),
          ].some(
            (candidate) =>
              candidate.contribution !== undefined &&
              CanonicalIdentity.serialize(candidate.contribution, 'preserve') === encoded &&
              this.#relationshipPlacement(edge, candidate.owner, contribution.targetId) ===
                contribution.scopeRelation,
          );
        if (!matches)
          throw new ProjectionScopeError('Event premises do not match the issued relationship');
        records.add(record.id);
        for (const id of witness.orderedWitness) {
          if (this.#records.has(id)) records.add(id);
          else associations.add(id);
        }
        continue;
      }
      if (
        witness.kind === 'qualified' &&
        witness.recordKind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment &&
        edge.family === 'authorization' &&
        this.#scene.schemaVersion === scopedProjectionVersion
      ) {
        knowledge ??= ProjectionRelations.knowledge(
          this.#records,
          this.#snapshot.provenance.facts,
          this.#snapshot.provenance.associations,
        );
        authorization ??= new ProjectionAuthorization(
          knowledge,
          this.#snapshot.associations,
          this.#excludedDeclarations,
        );
        const record = this.#record(witness.recordId);
        if (record.kind !== RecordKinds.AuthBackendBridge.AuthHandoffAssessment)
          throw new ProjectionScopeError('Authorization does not identify an assessed handoff');
        const members = new Set(
          this.#graph().nodes.flatMap((node) =>
            node.identity === 'primary' ? [node.primaryId] : [],
          ),
        );
        const owner = authorization.owner(record, members);
        if (owner === undefined)
          throw new ProjectionScopeError('Missing the authorization source owner');
        const direction = this.#relationshipPlacement(edge, owner, contribution.targetId);
        const checked = authorization.contributions(record, () => direction);
        if (
          !checked.some(
            (candidate) =>
              CanonicalIdentity.serialize(candidate, 'preserve') ===
              CanonicalIdentity.serialize(contribution, 'preserve'),
          )
        )
          throw new ProjectionScopeError(
            'Authorization premises do not match the issued relationship',
          );
        records.add(record.id);
        for (const id of witness.orderedWitness) {
          if (this.#records.has(id)) records.add(id);
          else associations.add(id);
        }
        continue;
      }
      if (
        witness.kind === 'qualified' &&
        (witness.recordKind === RecordKinds.SqlDatabase.StatementEffect ||
          witness.recordKind === RecordKinds.BackendSqlBridge.WriteClaim) &&
        edge.family === 'effect' &&
        this.#scene.schemaVersion === scopedProjectionVersion
      ) {
        knowledge ??= ProjectionRelations.knowledge(
          this.#records,
          this.#snapshot.provenance.facts,
          this.#snapshot.provenance.associations,
        );
        const same = (checked: RelationContribution | undefined) =>
          checked !== undefined &&
          CanonicalIdentity.serialize(checked, 'preserve') ===
            CanonicalIdentity.serialize(contribution, 'preserve');
        let matches = false;
        if (witness.recordKind === RecordKinds.BackendSqlBridge.WriteClaim) {
          writes ??= new ProjectionBackendWrites(
            knowledge,
            this.#snapshot.associations,
            this.#excludedDeclarations,
          );
          const members = new Set(
            this.#graph().nodes.flatMap((node) =>
              node.identity === 'primary' ? [node.primaryId] : [],
            ),
          );
          for (const write of writes.forScope(members, (source, target) =>
            !members.has(source) ? 'incoming' : members.has(target) ? 'internal' : 'outgoing',
          )) {
            if (write.targetOwner === undefined || !same(write.contribution)) continue;
            matches =
              this.#relationshipPlacement(edge, write.sourceOwner, write.targetOwner) ===
              contribution.scopeRelation;
            break;
          }
        } else {
          const direction = this.#relationshipPlacement(
            edge,
            contribution.sourceId,
            contribution.targetId,
          );
          const [definitionId] = witness.orderedWitness;
          if (definitionId !== undefined)
            matches = same(
              ProjectionSqlEffects.derive(
                this.#association(definitionId),
                knowledge,
                () => direction,
              )?.contribution,
            );
        }
        if (!matches)
          throw new ProjectionScopeError('SQL premises do not match the issued relationship');
        records.add(witness.recordId);
        for (const id of witness.orderedWitness) {
          if (this.#records.has(id)) records.add(id);
          else associations.add(id);
        }
        continue;
      }
      if (
        witness.kind === 'qualified' &&
        ((witness.recordKind === RecordKinds.ModuleReferenceResolution &&
          edge.family === 'module-reference') ||
          (witness.recordKind === RecordKinds.NextjsAppRouter.ComponentUse &&
            edge.family === 'framework-reference')) &&
        this.#scene.schemaVersion === scopedProjectionVersion
      ) {
        knowledge ??= ProjectionRelations.knowledge(this.#records, this.#snapshot.provenance.facts);
        const record = this.#record(witness.recordId);
        const direction = this.#relationshipPlacement(
          edge,
          contribution.sourceId,
          contribution.targetId,
        );
        const checked =
          record.kind === RecordKinds.ModuleReferenceResolution
            ? ProjectionRelations.resolvedModule(record, knowledge, () => direction)
            : record.kind === RecordKinds.NextjsAppRouter.ComponentUse
              ? ProjectionComponentUses.derive(record, knowledge, () => direction)
              : undefined;
        if (
          checked === undefined ||
          CanonicalIdentity.serialize(checked, 'preserve') !==
            CanonicalIdentity.serialize(contribution, 'preserve')
        )
          throw new ProjectionScopeError(
            witness.recordKind === RecordKinds.ModuleReferenceResolution
              ? 'Module premises do not match the issued relationship'
              : 'Component use premises do not match the issued relationship',
          );
        records.add(witness.recordId);
        for (const id of witness.orderedWitness) records.add(id);
        continue;
      }
      if (
        witness.kind === 'qualified' &&
        witness.recordKind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
        edge.family === 'request' &&
        this.#scene.schemaVersion === scopedProjectionVersion
      ) {
        requests ??= new ProjectionHttpRelations(this.#records, this.#snapshot);
        const receiver = this.#record(witness.recordId);
        const graph = this.#graph();
        const visible = new Set(
          graph.nodes.flatMap((node) => (node.identity === 'primary' ? [node.primaryId] : [])),
        );
        const endpoint = (id: string) => {
          const node = graph.nodes.find((entry) => entry.id === id);
          return node?.identity === 'primary' ? node.primaryId : node?.canonicalId;
        };
        const checked =
          receiver.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
          requests
            .forScope(visible)
            .some(
              (candidate) =>
                candidate.ownerId === endpoint(edge.sourceNodeId) &&
                candidate.targetOwnerId === endpoint(edge.targetNodeId) &&
                CanonicalIdentity.serialize(candidate.contribution, 'preserve') ===
                  CanonicalIdentity.serialize(contribution, 'preserve'),
            );
        if (!checked)
          throw new ProjectionScopeError('HTTP premises do not match the issued relationship');
        records.add(receiver.id);
        for (const id of witness.orderedWitness) {
          if (this.#records.has(id)) records.add(id);
          else associations.add(this.#association(id).id);
        }
        continue;
      }
      if (witness.kind !== 'association')
        throw new ProjectionScopeError('Relationship witness is unavailable');
      const canonical = this.#association(witness.associationId);
      if (
        canonical.kind !== witness.associationKind ||
        canonical.sourceId !== contribution.sourceId ||
        canonical.targetId !== contribution.targetId
      ) {
        throw new ProjectionScopeError(
          'Selected relationship has no matching canonical association',
        );
      }
      if (
        this.#scene.schemaVersion === scopedProjectionVersion &&
        ProjectionRelations.isWorkImplementation(canonical.kind)
      ) {
        knowledge ??= ProjectionRelations.knowledge(
          this.#records,
          this.#snapshot.provenance.facts,
          this.#snapshot.provenance.associations,
        );
        const direction = this.#relationshipPlacement(
          edge,
          contribution.sourceId,
          contribution.targetId,
        );
        const checked = ProjectionRelations.workImplementation(
          canonical,
          knowledge,
          () => direction,
        );
        if (
          edge.family !== 'implementation' ||
          checked === undefined ||
          CanonicalIdentity.serialize(checked, 'preserve') !==
            CanonicalIdentity.serialize(contribution, 'preserve')
        )
          throw new ProjectionScopeError(
            'Work implementation premises do not match the issued relationship',
          );
      }
      associations.add(canonical.id);
      for (const qualifier of contribution.qualifierIds) records.add(this.#record(qualifier).id);
    }
    return {
      kind: 'relation',
      family: edge.family,
      derivation: edge.derivation,
      contributions: edge.contributions,
      ...(progression.length === 0 ? {} : { progression }),
    };
  }

  #invocationContribution(
    edge: Extract<Edge, { kind: 'relation' }>,
    contribution: RelationContribution,
    knowledge: RelationshipKnowledge,
    selectedRecords: Set<string>,
    selectedAssociations: Set<string>,
    placements?: InvocationPlacement,
  ): void {
    const { witness } = contribution;
    if (witness.kind !== 'binding' || edge.family !== 'invocation')
      throw new ProjectionScopeError('Relationship witness is unavailable');
    const call = this.#record(witness.callSiteId);
    if (call.kind !== RecordKinds.CallSite || call.callerId === undefined)
      throw new ProjectionScopeError('Relationship has no callable owner');
    const source = placements?.owner(call.callerId);
    const target = placements?.owner(contribution.targetId);
    const direction = this.#relationshipPlacement(
      edge,
      source?.ownerId ?? call.callerId,
      target?.ownerId ?? contribution.targetId,
    );
    const placementSupport = [...(source?.supportIds ?? []), ...(target?.supportIds ?? [])];
    const encoded = CanonicalIdentity.serialize(contribution, 'preserve');
    const matches = ProjectionRelations.invocations(call, knowledge, () => direction).some(
      (candidate) =>
        CanonicalIdentity.serialize(
          ProjectionRelations.withPremiseSupport(candidate, placementSupport, knowledge),
          'preserve',
        ) === encoded,
    );
    if (!matches)
      throw new ProjectionScopeError('Invocation premises do not match the issued relationship');
    for (const id of [
      call.id,
      call.callerId,
      contribution.targetId,
      witness.writtenReferenceId,
      ...witness.bindingIds,
      ...contribution.qualifierIds,
      ...(ProjectionRelations.callPath(call, this.#records)?.map(({ id }) => id) ?? []),
    ])
      selectedRecords.add(id);
    for (const id of placementSupport) {
      if (this.#records.has(id)) selectedRecords.add(id);
      else selectedAssociations.add(this.#association(id).id);
    }
  }

  #relationshipPlacement(
    edge: Extract<Edge, { kind: 'relation' }>,
    sourceId: string,
    targetId: string,
  ): RelationContribution['scopeRelation'] {
    const graph = this.#graph();
    const source = graph.nodes.find(({ id }) => id === edge.sourceNodeId);
    const target = graph.nodes.find(({ id }) => id === edge.targetNodeId);
    const canonical = (node: Node | undefined) =>
      node?.identity === 'primary' ? node.primaryId : node?.canonicalId;
    if (canonical(source) !== sourceId || canonical(target) !== targetId)
      throw new ProjectionScopeError('Relationship endpoints do not match the issued placements');
    if (source?.identity === 'alias' && source.reason === 'outside-scope') return 'incoming';
    return target?.identity === 'alias' && target.reason === 'outside-scope'
      ? 'outgoing'
      : 'internal';
  }

  #progression(
    contribution: RelationContribution,
    witness: Extract<RelationContribution['witness'], { kind: 'qualified' }>,
    records: Set<string>,
    associations: Set<string>,
  ): WorkflowProgressionDetail {
    const transition = this.#record(witness.recordId);
    const scope = this.#scene.request.scope;
    const [support, invocation] = witness.orderedWitness;
    const scoped = this.#scene.schemaVersion === scopedProjectionVersion;
    const route =
      scoped && transition.kind === RecordKinds.WorkflowTransition
        ? new WorkflowProjectionPremises(this.#snapshot).transition(transition, () => true)
        : [];
    if (
      transition.kind !== RecordKinds.WorkflowTransition ||
      route === undefined ||
      scope.lens !== 'workflow' ||
      scope.anchor.kind !== 'record' ||
      scope.anchor.recordId !== transition.workflowId ||
      transition.fromStepId !== contribution.sourceId ||
      transition.toStepId !== contribution.targetId ||
      transition.witnessId !== support ||
      transition.invocationId !== invocation ||
      witness.orderedWitness.length !== (invocation === undefined ? 1 : 2) ||
      !this.#same(contribution.qualifierIds, transition.conditionEvidenceIds) ||
      !this.#same(
        contribution.contextIds,
        WorkflowProjectionPremises.contextIds(
          transition,
          scoped
            ? ProjectionRelations.knowledge(
                this.#records,
                this.#snapshot.provenance.facts,
                this.#snapshot.provenance.associations,
              )
            : undefined,
          route,
        ),
      )
    )
      throw new ProjectionScopeError('Selected progression has no matching workflow witness');
    records.add(transition.id);
    for (const id of route) {
      if (this.#records.has(id)) records.add(id);
      else associations.add(this.#association(id).id);
    }
    const canonical = this.#record(transition.witnessId);
    records.add(canonical.id);
    if (invocation !== undefined) records.add(this.#record(invocation).id);
    for (const id of transition.conditionEvidenceIds) records.add(this.#record(id).id);
    const detail = {
      transitionId: transition.id,
      mechanism: transition.progressionKind,
      basis: transition.basis,
      witnessId: transition.witnessId,
      conditionEvidenceIds: transition.conditionEvidenceIds,
    };
    if (canonical.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment) {
      const request = canonical.extensions;
      for (const id of [
        ...(request?.[ExtensionFields.FrontendBackendBridge.AssessedRequest] ?? []),
        ...(request?.[ExtensionFields.FrontendBackendBridge.ReceivingApplication] ?? []),
        ...(request?.[ExtensionFields.FrontendBackendBridge.ReceivingOperation] ?? []),
      ])
        records.add(this.#record(id).id);
      for (const path of InspectorRecordEvidence.browserPaths(canonical, (id) => this.#record(id)))
        records.add(path.id);
      return detail;
    }
    if (canonical.kind !== RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff) return detail;
    const extension = canonical.extensions;
    const [mediator] = extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffMediator] ?? [];
    const [claimSiteId] =
      extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite] ?? [];
    const [dispatchSiteId] =
      extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite] ?? [];
    if (mediator === undefined || claimSiteId === undefined || dispatchSiteId === undefined)
      throw new ProjectionScopeError('Incomplete canonical work handoff');
    const correlationKeys =
      extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationKey] ?? [];
    const correlationEvidenceIds =
      extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationEvidence] ?? [];
    const eligibilityEvidenceIds =
      extension?.[ExtensionFields.BackgroundWorkAndEvents.HandoffEligibilityEvidence] ?? [];
    for (const id of [
      mediator,
      claimSiteId,
      dispatchSiteId,
      ...correlationEvidenceIds,
      ...eligibilityEvidenceIds,
    ])
      records.add(this.#record(id).id);
    return {
      ...detail,
      handoff: {
        mediator: this.#brief(mediator),
        claimSiteId,
        dispatchSiteId,
        correlationKeys,
        correlationEvidenceIds,
        eligibilityEvidenceIds,
      },
    };
  }

  #same(observed: readonly string[], expected: readonly string[]): boolean {
    return observed.length === expected.length && expected.every((id) => observed.includes(id));
  }

  #overview(selection: SelectionKnowledge, assertionCount: number): Overview {
    const { label, subject, node, roles, navigation, disclosures, detail } = selection;
    const implementationSubjects = new Set<string>();
    for (const id of selection.associations) {
      const association = this.#association(id);
      if (association.kind === AssociationKinds.ImplementedBy)
        implementationSubjects.add(association.sourceId);
    }
    const coverage = this.#snapshot.coverage
      .filter(
        ({ subjectId, gapIds }) =>
          selection.records.has(subjectId) ||
          (gapIds.length > 0 && implementationSubjects.has(subjectId)),
      )
      .toSorted(ProjectionPaging.compareCoverage);
    const gapRecords = [
      ...new Set([...selection.records, ...coverage.flatMap(({ gapIds }) => gapIds)]),
    ]
      .map((id) => this.#record(id))
      .flatMap((record) =>
        record.kind === RecordKinds.AnalysisGap
          ? [{ gapId: record.id, subjectId: record.subjectId, reason: record.reason }]
          : [],
      );
    gapRecords.sort((a, b) => this.#compare(a.gapId, b.gapId));
    const limited = gapRecords.length > overviewListSize || coverage.length > overviewListSize;
    return {
      label,
      ...(subject === undefined ? {} : { primary: this.#brief(subject.id) }),
      ...(node === undefined
        ? {}
        : { placement: { nodeId: node.id, identity: node.identity, projectionKind: node.kind } }),
      roles,
      navigation,
      disclosures: limited ? [...disclosures, { reason: 'view-filtered' }] : disclosures,
      sceneDisclosures: this.#scene.disclosures,
      coverage: coverage
        .slice(0, overviewListSize)
        .map((entry) => ProjectionPaging.coverageEntry(entry).entry),
      gapRecords: gapRecords.slice(0, overviewListSize),
      detail,
      memberCount: selection.members.length,
      subjectCount: selection.records.size + selection.associations.size,
      assertionCount,
    };
  }

  #assertions(selection: SelectionKnowledge): readonly SupportedAssertion[] {
    const facts: SupportedAssertion[] = [];
    let supportedSources: ReadonlySet<string> | undefined;
    for (const fact of this.#snapshot.provenance.facts) {
      const { subjectId, predicateIri, object, supports } = fact;
      if (!selection.records.has(subjectId)) continue;
      const id = InspectorAssertionKeys.fact(fact);
      facts.push({
        entry: { kind: 'fact', id, subjectId, predicateIri, object, supportCount: supports.length },
        supports,
      });
    }
    for (const { associationId, supports } of this.#snapshot.provenance.associations) {
      if (!selection.associations.has(associationId)) continue;
      const id = InspectorAssertionKeys.association(associationId);
      const association = this.#association(associationId);
      const checkedSource =
        this.#scene.schemaVersion === scopedProjectionVersion &&
        (ProjectionRelations.isWorkImplementation(association.kind) ||
          (selection.detail.kind === 'relation' && selection.detail.family === 'event-binding'));
      if (checkedSource) {
        supportedSources ??= new Set(
          this.#snapshot.provenance.facts.flatMap(({ subjectId, supports }) =>
            supports.length > 0 && this.#records.get(subjectId)?.kind === RecordKinds.SourceSpan
              ? [subjectId]
              : [],
          ),
        );
      }
      const applicable = checkedSource
        ? ProjectionRelations.sourceBackedSupports(
            supports,
            (span) => supportedSources?.has(span) === true,
          )
        : supports;
      facts.push({
        entry: {
          kind: 'association',
          id,
          association,
          supportCount: applicable.length,
        },
        supports: applicable,
      });
    }
    return facts.sort((a, b) => this.#compare(a.entry.id, b.entry.id));
  }

  #assertion(assertions: readonly SupportedAssertion[], id: string): SupportedAssertion {
    const assertion = assertions.find((candidate) => candidate.entry.id === id);
    if (assertion === undefined)
      throw new ProjectionScopeError('Assertion is absent from the selection');
    return assertion;
  }

  #supports(
    assertion: SupportedAssertion,
  ): readonly { readonly entry: SupportEntry; readonly support: AssertionSupport }[] {
    return assertion.supports
      .map((support) => {
        const run = this.#snapshot.provenance.runs.find(
          (candidate) => candidate.id === support.runId,
        );
        if (run === undefined)
          throw new ProjectionScopeError('Assertion support requires producer provenance');
        const id = InspectorAssertionKeys.support(assertion.entry.id, support);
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
      .sort((a, b) => this.#compare(a.entry.id, b.entry.id));
  }

  #authorizationCases(selection: SelectionKnowledge): readonly ScopedAuthorizationCase[] {
    const { detail, associations } = selection;
    if (detail.kind !== 'relation' || detail.family !== 'authorization') return [];
    const qualifiers = new Set(detail.contributions.flatMap(({ qualifierIds }) => qualifierIds));
    const conditions = new Map<string, Set<string>>();
    for (const id of associations) {
      const link = this.#association(id);
      if (link.kind !== AssociationKinds.Auth.EvaluatesCondition || !qualifiers.has(link.sourceId))
        continue;
      const predicate = this.#record(link.targetId);
      if (predicate.kind !== RecordKinds.Auth.AuthorizationCondition) continue;
      const descriptions = conditions.get(link.sourceId) ?? new Set<string>();
      for (const label of predicate.extensions?.[ExtensionFields.Auth.ConditionDescription] ?? []) {
        if (label.trim()) descriptions.add(label);
      }
      conditions.set(link.sourceId, descriptions);
    }
    return [...qualifiers].sort().flatMap((id) => {
      const record = this.#records.get(id);
      const decision = record === undefined ? undefined : ProjectionAuthorization.decision(record);
      return decision === undefined
        ? []
        : [{ ...decision, conditions: [...(conditions.get(id) ?? [])].sort() }];
    });
  }

  #unresolvedWrites(selection: SelectionKnowledge): readonly ScopedUnresolvedWrite[] {
    const node = selection.node;
    if (node?.identity !== 'primary') return [];
    return node.contributingRecordIds.flatMap((id) => {
      const claim = this.#records.get(id);
      if (claim?.kind !== RecordKinds.BackendSqlBridge.WriteClaim) return [];
      const [effectId] = ProjectionBackendWrites.effectIds(claim);
      if (effectId === undefined || !selection.records.has(effectId)) return [];
      const effect = this.#records.get(effectId);
      if (effect?.kind !== RecordKinds.SqlDatabase.StatementEffect) return [];
      const [targetId] =
        effect.extensions?.[ExtensionFields.SqlDatabase.ActionTargetReference] ?? [];
      if (targetId === undefined || !selection.records.has(targetId)) return [];
      const target = this.#records.get(targetId);
      if (target?.kind !== RecordKinds.SqlDatabase.TargetReference) return [];
      const [writtenTarget] =
        target.extensions?.[ExtensionFields.SqlDatabase.WrittenTargetExpression] ?? [];
      return writtenTarget === undefined ? [] : [{ claimId: claim.id, writtenTarget }];
    });
  }

  #citations(
    selection: SelectionKnowledge,
    assertions: readonly SupportedAssertion[],
    citation: Citation,
  ): readonly string[] {
    if (citation.kind === 'record') {
      if (!selection.records.has(citation.recordId))
        throw new ProjectionScopeError('Record is absent from the selection');
      return InspectorRecordEvidence.ids(
        this.#record(citation.recordId),
        (id) => this.#record(id),
        {
          includeTable: selection.node === undefined,
          filterByContext:
            this.#scene.schemaVersion === scopedProjectionVersion &&
            selection.detail.kind === 'relation' &&
            (selection.detail.family === 'framework-reference' ||
              selection.detail.family === 'authorization' ||
              selection.detail.family === 'event-binding'),
          allows: (id) => this.#records.has(id),
        },
      );
    }
    const support = this.#supports(this.#assertion(assertions, citation.assertionId)).find(
      (candidate) => candidate.entry.id === citation.supportId,
    );
    if (support === undefined)
      throw new ProjectionScopeError('Support is absent from the selected assertion');
    return support.support.evidenceIds.toSorted();
  }

  #location(id: string): EvidenceLocation {
    const record = this.#record(id);
    if (record.kind !== RecordKinds.SourceSpan)
      throw new ProjectionScopeError('Citation does not identify a source span');
    const revision = this.#record(record.revisionId);
    if (revision.kind !== RecordKinds.SourceRevision)
      throw new ProjectionScopeError('Source span has no pinned origin');
    const { repositoryIdentifier, revisionIdentifier } = revision;
    this.#evidence.authorizeOrigin({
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
      origin: revisionId === this.#snapshot.sourceRevisionId ? 'primary' : 'external',
    };
  }

  #source(id: string): SourceResult {
    const location = this.#location(id);
    const origin = {
      repository: location.repositoryIdentifier,
      revision: location.revisionIdentifier,
    };
    try {
      return { status: 'verified', location, excerpt: this.#evidence.verify(origin, location) };
    } catch (error) {
      if (!(error instanceof EvidenceVerificationError)) throw error;
      if (error.issue === EvidenceIssue.Unavailable) return { status: 'unavailable', location };
      return { status: 'integrity-failure', location };
    }
  }

  #combine<Value extends { readonly id: string }>(
    projected: readonly Value[],
    selected: readonly Value[],
  ): readonly Value[] {
    return [...new Map([...projected, ...selected].map((value) => [value.id, value])).values()];
  }

  #graph(): Extract<InspectableScene, { kind: 'graph' }> {
    if (this.#scene.kind !== 'graph')
      throw new ProjectionScopeError('Selection requires a graph scene');
    return this.#scene;
  }

  #record(id: string): SirRecord {
    const record = this.#records.get(id);
    if (record === undefined) throw new ProjectionScopeError('Inspector record is unavailable');
    return record;
  }

  #association(id: string): Association {
    const association = this.#associations.get(id);
    if (association === undefined)
      throw new ProjectionScopeError('Inspector association is unavailable');
    return association;
  }

  #brief(id: string): RecordBrief {
    const record = this.#record(id);
    return {
      id,
      recordKind: record.kind,
      label:
        record.kind === RecordKinds.AnalysisGap
          ? record.reason
          : (record.descriptiveName ?? record.kind),
    };
  }

  #compare(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  #sort<Item extends { readonly id: string }>(items: Item[]): Item[] {
    return items.sort((a, b) => this.#compare(a.id, b.id));
  }
}
