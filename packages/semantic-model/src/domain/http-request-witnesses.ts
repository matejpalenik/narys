import type {
  Association,
  AssociationId,
  Record_BehaviorPath,
  Record_CallSite,
  Record_Operation,
  Record_frontend_OutboundHttpRequest,
  Record_frontend_backend_bridge_ReceiverAssessment,
  RecordId,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';

const continuationPredicate = 'urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5';

/** A checked browser path, its exact invocation, and the mounted handler it can reach. */
export interface HttpRequestWitness {
  readonly assessment: Record_frontend_backend_bridge_ReceiverAssessment;
  readonly outbound: Record_frontend_OutboundHttpRequest;
  readonly pathId: RecordId<typeof RecordKinds.BehaviorPath>;
  readonly call: Record_CallSite;
  readonly operation: Record_Operation;
  readonly receivingApplicationId: RecordId<typeof RecordKinds.Application>;
  readonly handlerId: RecordId<typeof RecordKinds.Callable>;
  readonly conditions: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly evidence: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly premiseIds: readonly RecordId[];
  readonly routeAssociations: readonly AssociationId[];
  /** Applicable user-action assertions for the checked initial browser path. */
  readonly browserPathAssociations: readonly Pick<Association, 'id' | 'sourceId'>[];
  readonly qualifierIds: readonly RecordId[];
}

/** Resolves the canonical parts of a possible request without treating it as a direct invocation. */
export class HttpRequestWitnesses {
  readonly #paths: Map<string, Pick<Association, 'id' | 'sourceId'>[]> = new Map<
    string,
    Pick<Association, 'id' | 'sourceId'>[]
  >();
  readonly #launches: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #registrations: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #operations: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #guardOwners: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #guardPremises: Map<string, RecordId> = new Map<string, RecordId>();
  readonly #byInvocation: Map<string, HttpRequestWitness[]> = new Map<
    string,
    HttpRequestWitness[]
  >();
  readonly #byAssessment: Map<string, HttpRequestWitness> = new Map<string, HttpRequestWitness>();
  #continuations: ReadonlyMap<string, Snapshot['provenance']['facts'][number]> | undefined;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #provenance: Snapshot['provenance'];

  public constructor(
    records: ReadonlyMap<string, SirRecord>,
    associations: Iterable<Association>,
    provenance: Snapshot['provenance'],
  ) {
    this.#records = records;
    this.#provenance = provenance;

    for (const { id, kind, sourceId, targetId } of associations) {
      if (
        kind === AssociationKinds.Frontend.HasBrowserBehaviorPath &&
        records.get(sourceId)?.kind === RecordKinds.Frontend.UserAction
      ) {
        const links = this.#paths.get(targetId) ?? [];
        links.push({ id, sourceId });
        this.#paths.set(targetId, links);
      }
      if (kind === AssociationKinds.Frontend.CanInitiateOutboundRequest)
        this.#add(this.#launches, sourceId, targetId);
      if (kind === AssociationKinds.Backend.HasRouteRegistration)
        this.#add(this.#registrations, sourceId, targetId);
      if (kind === AssociationKinds.Backend.ExposesHttpOperation)
        this.#add(this.#operations, sourceId, targetId);
    }
    for (const record of records.values()) {
      if (
        'ownerId' in record &&
        record.ownerId !== undefined &&
        'guardId' in record &&
        record.guardId !== undefined
      ) {
        this.#add(this.#guardOwners, record.guardId, record.ownerId);
        const key = CanonicalIdentity.tuple([record.guardId, record.ownerId]);
        const previous = this.#guardPremises.get(key);
        if (previous === undefined || record.id < previous) this.#guardPremises.set(key, record.id);
      }
    }
    for (const assessment of records.values()) {
      if (assessment.kind !== RecordKinds.FrontendBackendBridge.ReceiverAssessment) continue;
      const witness = this.#resolve(assessment);
      if (witness === undefined) continue;
      this.#byAssessment.set(assessment.id, witness);
      const uses = this.#byInvocation.get(witness.call.id) ?? [];
      uses.push(witness);
      this.#byInvocation.set(witness.call.id, uses);
    }
  }

  public at(call: RecordId<typeof RecordKinds.CallSite>): readonly HttpRequestWitness[] {
    return this.#byInvocation.get(call) ?? [];
  }

  public forAssessment(assessment: RecordId): HttpRequestWitness | undefined {
    return this.#byAssessment.get(assessment);
  }

  #resolve(
    assessment: Record_frontend_backend_bridge_ReceiverAssessment,
  ): HttpRequestWitness | undefined {
    const fields = assessment.extensions;
    const [state] = fields?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution] ?? [];
    if (state !== 'resolved') return undefined;
    const outbound = this.#read(fields?.[ExtensionFields.FrontendBackendBridge.AssessedRequest]);
    const application = this.#read(
      fields?.[ExtensionFields.FrontendBackendBridge.ReceivingApplication],
    );
    const operation = this.#read(
      fields?.[ExtensionFields.FrontendBackendBridge.ReceivingOperation],
    );
    const path = this.#read(fields?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]);
    if (
      outbound?.kind !== RecordKinds.Frontend.OutboundHttpRequest ||
      application?.kind !== RecordKinds.Application ||
      operation?.kind !== RecordKinds.Operation ||
      path?.kind !== RecordKinds.BehaviorPath
    )
      return undefined;
    const browserPathAssociations = this.#paths.get(path.id);
    if (browserPathAssociations === undefined) return undefined;
    const registration = [...(this.#registrations.get(application.id) ?? [])]
      .sort()
      .find((id) => this.#operations.get(id)?.has(operation.id));
    if (registration === undefined) return undefined;
    const registrationId = CanonicalIdentity.decodeRecordId(registration);
    const call = this.#read(outbound.extensions?.[ExtensionFields.Frontend.RequestCallSite]);
    const reference = this.#read(
      operation.extensions?.[ExtensionFields.Backend.HttpHandlerReference],
    );
    const handler = this.#read(operation.extensions?.[ExtensionFields.Backend.HttpHandlerBinding]);
    const [sendMethod] =
      outbound.extensions?.[ExtensionFields.Frontend.OutboundRequestMethod] ?? [];
    const [receiveMethod] = operation.extensions?.[ExtensionFields.Backend.HttpMethod] ?? [];
    if (
      call?.kind !== RecordKinds.CallSite ||
      sendMethod === undefined ||
      sendMethod !== receiveMethod ||
      reference?.kind !== RecordKinds.WrittenCallableReference ||
      handler?.kind !== RecordKinds.TargetBinding ||
      handler.referenceId !== reference.id ||
      handler.bindingLevel !== 'implementation' ||
      this.#records.get(handler.callableId)?.kind !== RecordKinds.Callable
    )
      return undefined;
    const origin = this.#path(path, outbound.id, call);
    if (origin === undefined) return undefined;
    const evidence = [
      ...new Set([
        ...assessment.evidenceIds,
        ...origin.evidence,
        ...(fields?.[ExtensionFields.FrontendBackendBridge.RequestEvidence] ?? []),
        ...(fields?.[ExtensionFields.FrontendBackendBridge.ApplicationContextEvidence] ?? []),
        ...(fields?.[ExtensionFields.FrontendBackendBridge.ReceivingOperationEvidence] ?? []),
      ]),
    ].sort();
    return {
      assessment,
      outbound,
      pathId: path.id,
      call,
      operation,
      receivingApplicationId: application.id,
      handlerId: handler.callableId,
      conditions: origin.conditions,
      evidence,
      premiseIds: [
        ...origin.premiseIds,
        outbound.id,
        application.id,
        registrationId,
        operation.id,
        reference.id,
        handler.id,
        handler.callableId,
      ],
      routeAssociations: [
        CanonicalIdentity.associationId(
          AssociationKinds.Backend.HasRouteRegistration,
          application.id,
          registrationId,
        ),
        CanonicalIdentity.associationId(
          AssociationKinds.Backend.ExposesHttpOperation,
          registrationId,
          operation.id,
        ),
        CanonicalIdentity.associationId(
          AssociationKinds.Frontend.CanInitiateOutboundRequest,
          origin.finalPathId,
          outbound.id,
        ),
      ],
      browserPathAssociations: browserPathAssociations.toSorted((a, b) =>
        a.id < b.id ? -1 : Number(a.id > b.id),
      ),
      qualifierIds: origin.qualifierIds,
    };
  }

  #path(first: Record_BehaviorPath, requestId: string, call: Record_CallSite) {
    const visited = new Set<string>();
    const conditions = new Set<RecordId<typeof RecordKinds.SourceSpan>>();
    const evidence = new Set<RecordId<typeof RecordKinds.SourceSpan>>();
    const premiseIds = new Set<RecordId>();
    const qualifierIds = new Set<RecordId>();
    let node = first;
    for (;;) {
      if (visited.has(node.id)) return undefined;
      visited.add(node.id);
      premiseIds.add(node.id);
      for (const id of node.evidenceIds) evidence.add(id);
      for (const id of [...node.requiredTrueGuardIds, ...node.requiredFalseGuardIds]) {
        const guard = this.#records.get(id);
        if (
          guard?.kind !== RecordKinds.GuardCondition ||
          node.callableId === undefined ||
          !this.#guardOwners.get(id)?.has(node.callableId)
        )
          return undefined;
        const owner = this.#guardPremises.get(CanonicalIdentity.tuple([id, node.callableId]));
        if (owner === undefined) return undefined;
        premiseIds.add(owner);
        premiseIds.add(guard.id);
        qualifierIds.add(node.id);
        qualifierIds.add(guard.id);
        for (const span of guard.evidenceIds) conditions.add(span);
      }
      const site = this.#records.get(node.leadingCallSiteId ?? '');
      if (site?.kind !== RecordKinds.CallSite || node.callableId !== site.callerId)
        return undefined;
      premiseIds.add(site.id);
      premiseIds.add(site.targetReferenceId);
      if (site.callerId !== undefined) premiseIds.add(site.callerId);
      if (node.nextPathId === undefined) {
        return site.id === call.id && this.#launches.get(node.id)?.has(requestId)
          ? {
              conditions: [...conditions].sort(),
              evidence: [...evidence].sort(),
              premiseIds: [...premiseIds],
              qualifierIds: [...qualifierIds].sort(),
              finalPathId: node.id,
            }
          : undefined;
      }
      const next = this.#records.get(node.nextPathId);
      if (next?.kind !== RecordKinds.BehaviorPath) return undefined;
      const continuation = this.#continuation(node, site, next);
      if (continuation === undefined) return undefined;
      if (continuation !== 'framework') premiseIds.add(continuation);
      node = next;
    }
  }

  #continuation(
    node: Record_BehaviorPath,
    site: Record_CallSite,
    next: Record_BehaviorPath,
  ): RecordId<typeof RecordKinds.TargetBinding> | 'framework' | undefined {
    if (node.selectedBindingIds.length > 0) {
      return [...node.selectedBindingIds].sort().find((id) => {
        const binding = this.#records.get(id);
        return (
          binding?.kind === RecordKinds.TargetBinding &&
          binding.callableId === next.callableId &&
          binding.referenceId === site.targetReferenceId &&
          site.applicableBindingIds.includes(id)
        );
      });
    }

    // Framework wiring can support an immediate continuation without selecting a call target.
    const target = this.#records.get(next.callableId ?? '');
    if (target?.kind !== RecordKinds.Callable) return undefined;
    this.#continuations ??= this.#indexContinuations();
    const fact = this.#continuations.get(node.id);
    if (fact?.object.kind !== 'iri' || fact.object.value !== next.id) return undefined;
    const established = fact.supports.some(({ basis, runId, evidenceIds }) => {
      const evidence = new Set(evidenceIds);
      return (
        basis === 'deterministic' &&
        this.#provenance.runs.some((run) => run.id === runId && run.producer === 'typescript') &&
        site.evidenceIds.some((id) => evidence.has(id)) &&
        target.evidenceIds.some((id) => evidence.has(id)) &&
        evidenceIds.some((id) => !site.evidenceIds.includes(id) && !target.evidenceIds.includes(id))
      );
    });
    return established ? 'framework' : undefined;
  }

  #indexContinuations(): ReadonlyMap<string, Snapshot['provenance']['facts'][number]> {
    const facts = new Map<string, Snapshot['provenance']['facts'][number]>();
    for (const fact of this.#provenance.facts)
      if (fact.predicateIri === continuationPredicate) facts.set(fact.subjectId, fact);
    return facts;
  }

  #read(ids: readonly string[] | undefined): SirRecord | undefined {
    const [id] = ids ?? [];
    return ids?.length === 1 && id !== undefined ? this.#records.get(id) : undefined;
  }

  #add(index: Map<string, Set<string>>, from: string, to: string): void {
    const targets = index.get(from) ?? new Set<string>();
    targets.add(to);
    index.set(from, targets);
  }
}
