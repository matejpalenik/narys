import type {
  Association,
  Record_auth_backend_bridge_AuthHandoffAssessment,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { ProjectionBackendPaths } from './projection-backend-paths';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

type Assessment = Record_auth_backend_bridge_AuthHandoffAssessment;
type Direction = (source: string, target: string) => RelationContribution['scopeRelation'];

const gateRelations = [
  AssociationKinds.Auth.GuardsOperation,
  AssociationKinds.Auth.GuardsResource,
  AssociationKinds.Auth.EvaluatesCondition,
  AssociationKinds.Auth.EvaluatesRequestIdentity,
  AssociationKinds.Auth.EvaluatesRoleAssignment,
  AssociationKinds.Auth.UsesEffectiveRole,
] as const satisfies readonly Association['kind'][];
const gateKinds: ReadonlySet<Association['kind']> = new Set(gateRelations);

/** Projects source-defined authorization checks through the assessed mounted operation. */
export class ProjectionAuthorization {
  readonly #paths: ProjectionBackendPaths;
  readonly #gates: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #expectedGateLinks: Map<string, number> = new Map<string, number>();
  readonly #knowledge: RelationshipKnowledge;

  public constructor(
    knowledge: RelationshipKnowledge,
    associations: readonly Association[],
    excludedDeclarations?: ReadonlySet<string>,
    unfiltered?: readonly Association[],
  ) {
    this.#knowledge = knowledge;

    this.#paths = new ProjectionBackendPaths(knowledge, associations, excludedDeclarations);
    for (const link of associations) {
      if (!gateKinds.has(link.kind)) continue;
      const links = this.#gates.get(link.sourceId) ?? [];
      links.push(link);
      this.#gates.set(link.sourceId, links);
    }
    for (const link of unfiltered ?? []) {
      if (gateKinds.has(link.kind))
        this.#expectedGateLinks.set(
          link.sourceId,
          (this.#expectedGateLinks.get(link.sourceId) ?? 0) + 1,
        );
    }
  }

  /** Loads the exact assessed gates, identity mechanism and cited evidence. */
  public static links(this: void, record: SirRecord): readonly RecordId[] {
    if (record.kind !== RecordKinds.AuthBackendBridge.AuthHandoffAssessment) return [];
    return [
      ...ProjectionAuthorization.gateIds(record),
      ...ProjectionAuthorization.evidenceIds(record),
      ...(record.extensions?.[ExtensionFields.AuthBackendBridge.SelectedRequestIdentityBinding] ??
        []),
    ];
  }

  /** Returns the gate links that carry the outcome, conditions and protected scope. */
  public static get gateRelations(): typeof gateRelations {
    return gateRelations;
  }

  /** Returns the exact gate cases selected for this permission assessment. */
  public static gateIds(this: void, record: SirRecord): readonly RecordId[] {
    return record.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment
      ? (record.extensions?.[ExtensionFields.AuthBackendBridge.SelectedAuthorizationGate] ?? [])
      : [];
  }

  /** Returns the independently scoped source citations for the assessment. */
  public static evidenceIds(
    record: Assessment,
  ): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    const ext = record.extensions;
    return [
      ...new Set([
        ...record.evidenceIds,
        ...(ext?.[ExtensionFields.AuthBackendBridge.HttpRegistrationEvidence] ?? []),
        ...(ext?.[ExtensionFields.AuthBackendBridge.AuthPathEvidence] ?? []),
        ...(ext?.[ExtensionFields.AuthBackendBridge.AuthInputEvidence] ?? []),
        ...(ext?.[ExtensionFields.AuthBackendBridge.AuthTargetEvidence] ?? []),
      ]),
    ].sort();
  }

  /** Identifies the recorded permission and source-defined outcome for a gate. */
  public static decision(record: SirRecord):
    | {
        readonly gateId: RecordId<typeof RecordKinds.Auth.AuthorizationGate>;
        readonly permission: string;
        readonly outcome: 'allow' | 'deny';
      }
    | undefined {
    if (record.kind !== RecordKinds.Auth.AuthorizationGate) return undefined;
    const permissions = record.extensions?.[ExtensionFields.Auth.RequestedPermission] ?? [];
    const outcomes = record.extensions?.[ExtensionFields.Auth.AuthorizationOutcome] ?? [];
    const [permission] = permissions;
    const [outcome] = outcomes;
    return permissions.length === 1 &&
      permission !== undefined &&
      permission.trim() &&
      outcomes.length === 1 &&
      (outcome === 'allow' || outcome === 'deny')
      ? ({ gateId: record.id, permission, outcome } as const)
      : undefined;
  }

  /** Preserves the assessed operation and its role when grouped under a visible application. */
  public owner(record: Assessment, members: ReadonlySet<string>): string | undefined {
    const operation = this.#operation(record);
    if (operation === undefined) return undefined;
    if (members.has(operation)) return operation;
    const application = this.#paths.application(operation);
    return application !== undefined && members.has(application) ? application : undefined;
  }

  /** Returns the individually supported gate scenarios for the selected implementation. */
  public contributions(record: Assessment, direction: Direction): readonly RelationContribution[] {
    const { records } = this.#knowledge;
    const operationId = this.#operation(record);
    const ext = record.extensions;
    const [root] = ext?.[ExtensionFields.AuthBackendBridge.SelectedBackendPath] ?? [];
    const [callId] = ext?.[ExtensionFields.AuthBackendBridge.AssessedAuthCallSite] ?? [];
    const uses = ext?.[ExtensionFields.AuthBackendBridge.AssessedAuthUse] ?? [];
    const resolutions = ext?.[ExtensionFields.AuthBackendBridge.AuthHandoffResolution] ?? [];
    if (
      operationId === undefined ||
      uses.length !== 1 ||
      uses[0] !== 'permission-check' ||
      resolutions.length !== 1 ||
      resolutions[0] !== 'resolved' ||
      ext?.[ExtensionFields.AuthBackendBridge.SelectedBackendPath]?.length !== 1 ||
      root === undefined ||
      ext[ExtensionFields.AuthBackendBridge.AssessedAuthCallSite]?.length !== 1 ||
      callId === undefined
    )
      return [];

    const steps = [
      ...this.#paths.steps(
        operationId,
        ({ leadingCallSiteId }) => leadingCallSiteId === callId,
        root,
      ),
    ];
    const [selected] = steps;
    if (steps.length !== 1 || selected?.implementation === undefined) return [];
    const binding = records.get(selected.implementation);
    const call = records.get(callId);
    const registration = records.get(selected.registrationId);
    const app = records.get(selected.applicationId);
    if (
      binding?.kind !== RecordKinds.TargetBinding ||
      call?.kind !== RecordKinds.CallSite ||
      call.callerId === undefined ||
      call.callerId !== selected.step.callableId ||
      registration?.kind !== RecordKinds.Backend.RouteRegistration ||
      app?.kind !== RecordKinds.Application ||
      !app.facets?.some(({ kind }) => kind === FacetKinds.Backend.HttpBackendApplication)
    )
      return [];
    const target = records.get(binding.callableId);
    const registrationEvidence =
      ext[ExtensionFields.AuthBackendBridge.HttpRegistrationEvidence] ?? [];
    const pathEvidence = ext[ExtensionFields.AuthBackendBridge.AuthPathEvidence] ?? [];
    const targetEvidence = ext[ExtensionFields.AuthBackendBridge.AuthTargetEvidence] ?? [];
    if (
      target?.kind !== RecordKinds.Callable ||
      !registrationEvidence.some((id) => registration.evidenceIds.includes(id)) ||
      !pathEvidence.some((id) => call.evidenceIds.includes(id))
    )
      return [];
    const evidence = [
      ...registrationEvidence,
      ...pathEvidence,
      ...(ext[ExtensionFields.AuthBackendBridge.AuthInputEvidence] ?? []),
      ...targetEvidence,
    ];
    const location = records.get(registrationEvidence[0] ?? '');
    if (
      location?.kind !== RecordKinds.SourceSpan ||
      !evidence.every((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan && span.revisionId === location.revisionId;
      })
    )
      return [];
    const premise = [record.id, ...selected.premises, ...evidence];
    const gateIds = ProjectionAuthorization.gateIds(record);
    const gates = gateIds.flatMap((id) => this.#gate(id, target, targetEvidence));
    if (
      new Set(
        gates.map(({ operation, resource, permission }) =>
          CanonicalIdentity.tuple([operation, resource, permission]),
        ),
      ).size > 1
    )
      return [];
    return gates.flatMap(({ id, ids, conditions }) => {
      const orderedWitness = [...new Set([...selected.premises, ...evidence, ...ids])];
      if ([...premise, ...ids].some((id) => this.#knowledge.bases(id).length === 0)) return [];
      return [
        ProjectionRelations.withPremiseSupport(
          {
            sourceId: operationId,
            targetId: target.id,
            scopeRelation: direction(operationId, target.id),
            modality: 'possible-implementation',
            witness: {
              kind: 'qualified',
              recordKind: record.kind,
              recordId: record.id,
              orderedWitness,
            },
            supportBases: [],
            contextIds: [],
            qualifierIds: [...new Set([...selected.qualifiers, id, ...conditions])].sort(),
          },
          [record.id, ...orderedWitness],
          this.#knowledge,
        ),
      ];
    });
  }

  #operation(record: Assessment): RecordId<typeof RecordKinds.Operation> | undefined {
    const operations =
      record.extensions?.[ExtensionFields.AuthBackendBridge.AssessedHttpOperation] ?? [];
    const [id] = operations;
    return operations.length === 1 &&
      id !== undefined &&
      this.#knowledge.records.get(id)?.kind === RecordKinds.Operation
      ? id
      : undefined;
  }

  #gate(
    id: RecordId,
    target: SirRecord,
    targetEvidence: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ) {
    const { records } = this.#knowledge;
    const gate = records.get(id);
    const relations = this.#gates.get(id) ?? [];
    if (
      gate?.kind !== RecordKinds.Auth.AuthorizationGate ||
      (this.#expectedGateLinks.get(id) ?? relations.length) !== relations.length
    )
      return [];
    const decision = ProjectionAuthorization.decision(gate);
    const operation = relations.filter(
      ({ kind }) => kind === AssociationKinds.Auth.GuardsOperation,
    );
    const resource = relations.filter(({ kind }) => kind === AssociationKinds.Auth.GuardsResource);
    const [protectedOperation] = operation;
    const [protectedResource] = resource;
    const conditions = relations
      .filter(({ kind }) => kind === AssociationKinds.Auth.EvaluatesCondition)
      .map(({ targetId }) => targetId);
    const anchoredConditions = conditions.filter((id) => {
      const condition = records.get(id);
      return (
        condition?.kind === RecordKinds.Auth.AuthorizationCondition &&
        condition.evidenceIds.length > 0
      );
    });
    const evidence = [
      ...new Set([
        ...gate.evidenceIds,
        ...relations.flatMap(({ targetId }) => records.get(targetId)?.evidenceIds ?? []),
      ]),
    ].sort();
    const anchors = targetEvidence.filter(
      (span) => target.evidenceIds.includes(span) && gate.evidenceIds.includes(span),
    );
    if (
      decision === undefined ||
      anchors.length === 0 ||
      operation.length !== 1 ||
      protectedOperation === undefined ||
      records.get(protectedOperation.targetId)?.kind !== RecordKinds.Auth.ProtectedOperation ||
      resource.length !== 1 ||
      protectedResource === undefined ||
      records.get(protectedResource.targetId)?.kind !== RecordKinds.Auth.ProtectedResource ||
      conditions.length === 0 ||
      anchoredConditions.length !== conditions.length ||
      !evidence.every((span) => records.get(span)?.kind === RecordKinds.SourceSpan)
    )
      return [];
    return [
      {
        id,
        operation: protectedOperation.targetId,
        resource: protectedResource.targetId,
        permission: decision.permission,
        conditions,
        ids: [id, ...evidence, ...relations.flatMap(({ id, targetId }) => [id, targetId]).sort()],
      },
    ];
  }
}
