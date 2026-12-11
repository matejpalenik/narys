import type {
  Association,
  Record_auth_backend_bridge_AuthHandoffAssessment,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { ProjectionBackendPaths } from './projection-backend-paths';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

type Assessment = Record_auth_backend_bridge_AuthHandoffAssessment;
type Direction = (source: string, target: string) => RelationContribution['scopeRelation'];

const gateRelations = [
  'auth.GuardsOperation',
  'auth.GuardsResource',
  'auth.EvaluatesCondition',
  'auth.EvaluatesRequestIdentity',
  'auth.EvaluatesRoleAssignment',
  'auth.UsesEffectiveRole',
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
    if (record.kind !== 'auth_backend_bridge.AuthHandoffAssessment') return [];
    return [
      ...ProjectionAuthorization.gateIds(record),
      ...ProjectionAuthorization.evidenceIds(record),
      ...(record.extensions?.['auth_backend_bridge.selectedRequestIdentityBinding'] ?? []),
    ];
  }

  /** Returns the gate links that carry the outcome, conditions and protected scope. */
  public static get gateRelations(): typeof gateRelations {
    return gateRelations;
  }

  /** Returns the exact gate cases selected for this permission assessment. */
  public static gateIds(this: void, record: SirRecord): readonly RecordId[] {
    return record.kind === 'auth_backend_bridge.AuthHandoffAssessment'
      ? (record.extensions?.['auth_backend_bridge.selectedAuthorizationGate'] ?? [])
      : [];
  }

  /** Returns the independently scoped source citations for the assessment. */
  public static evidenceIds(record: Assessment): readonly RecordId<'SourceSpan'>[] {
    const ext = record.extensions;
    return [
      ...new Set([
        ...record.evidenceIds,
        ...(ext?.['auth_backend_bridge.httpRegistrationEvidence'] ?? []),
        ...(ext?.['auth_backend_bridge.authPathEvidence'] ?? []),
        ...(ext?.['auth_backend_bridge.authInputEvidence'] ?? []),
        ...(ext?.['auth_backend_bridge.authTargetEvidence'] ?? []),
      ]),
    ].sort();
  }

  /** Identifies the recorded permission and source-defined outcome for a gate. */
  public static decision(record: SirRecord):
    | {
        readonly gateId: RecordId<'auth.AuthorizationGate'>;
        readonly permission: string;
        readonly outcome: 'allow' | 'deny';
      }
    | undefined {
    if (record.kind !== 'auth.AuthorizationGate') return undefined;
    const permissions = record.extensions?.['auth.requestedPermission'] ?? [];
    const outcomes = record.extensions?.['auth.authorizationOutcome'] ?? [];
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
    const [root] = ext?.['auth_backend_bridge.selectedBackendPath'] ?? [];
    const [callId] = ext?.['auth_backend_bridge.assessedAuthCallSite'] ?? [];
    if (
      operationId === undefined ||
      ext?.['auth_backend_bridge.assessedAuthUse']?.length !== 1 ||
      ext['auth_backend_bridge.assessedAuthUse'][0] !== 'permission-check' ||
      ext['auth_backend_bridge.authHandoffResolution']?.length !== 1 ||
      ext['auth_backend_bridge.authHandoffResolution'][0] !== 'resolved' ||
      ext['auth_backend_bridge.selectedBackendPath']?.length !== 1 ||
      root === undefined ||
      ext['auth_backend_bridge.assessedAuthCallSite']?.length !== 1 ||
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
      binding?.kind !== 'TargetBinding' ||
      call?.kind !== 'CallSite' ||
      call.callerId === undefined ||
      call.callerId !== selected.step.callableId ||
      registration?.kind !== 'backend.RouteRegistration' ||
      app?.kind !== 'Application' ||
      !app.facets?.some(({ kind }) => kind === 'backend.HttpBackendApplication')
    )
      return [];
    const target = records.get(binding.callableId);
    const registrationEvidence = ext['auth_backend_bridge.httpRegistrationEvidence'] ?? [];
    const pathEvidence = ext['auth_backend_bridge.authPathEvidence'] ?? [];
    const targetEvidence = ext['auth_backend_bridge.authTargetEvidence'] ?? [];
    if (
      target?.kind !== 'Callable' ||
      !registrationEvidence.some((id) => registration.evidenceIds.includes(id)) ||
      !pathEvidence.some((id) => call.evidenceIds.includes(id))
    )
      return [];
    const evidence = [
      ...registrationEvidence,
      ...pathEvidence,
      ...(ext['auth_backend_bridge.authInputEvidence'] ?? []),
      ...targetEvidence,
    ];
    const location = records.get(registrationEvidence[0] ?? '');
    if (
      location?.kind !== 'SourceSpan' ||
      !evidence.every((id) => {
        const span = records.get(id);
        return span?.kind === 'SourceSpan' && span.revisionId === location.revisionId;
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

  #operation(record: Assessment): RecordId<'Operation'> | undefined {
    const operations = record.extensions?.['auth_backend_bridge.assessedHttpOperation'] ?? [];
    const [id] = operations;
    return operations.length === 1 &&
      id !== undefined &&
      this.#knowledge.records.get(id)?.kind === 'Operation'
      ? id
      : undefined;
  }

  #gate(id: RecordId, target: SirRecord, targetEvidence: readonly RecordId<'SourceSpan'>[]) {
    const { records } = this.#knowledge;
    const gate = records.get(id);
    const relations = this.#gates.get(id) ?? [];
    if (
      gate?.kind !== 'auth.AuthorizationGate' ||
      (this.#expectedGateLinks.get(id) ?? relations.length) !== relations.length
    )
      return [];
    const decision = ProjectionAuthorization.decision(gate);
    const operation = relations.filter(({ kind }) => kind === 'auth.GuardsOperation');
    const resource = relations.filter(({ kind }) => kind === 'auth.GuardsResource');
    const [protectedOperation] = operation;
    const [protectedResource] = resource;
    const conditions = relations
      .filter(({ kind }) => kind === 'auth.EvaluatesCondition')
      .map(({ targetId }) => targetId);
    const anchoredConditions = conditions.filter((id) => {
      const condition = records.get(id);
      return condition?.kind === 'auth.AuthorizationCondition' && condition.evidenceIds.length > 0;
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
      records.get(protectedOperation.targetId)?.kind !== 'auth.ProtectedOperation' ||
      resource.length !== 1 ||
      protectedResource === undefined ||
      records.get(protectedResource.targetId)?.kind !== 'auth.ProtectedResource' ||
      conditions.length === 0 ||
      anchoredConditions.length !== conditions.length ||
      !evidence.every((span) => records.get(span)?.kind === 'SourceSpan')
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
