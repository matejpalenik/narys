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
import { CanonicalIdentity } from './canonical-identity';

const continuationPredicate = 'urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5';

/** A checked browser path, its exact invocation, and the mounted handler it can reach. */
export interface HttpRequestWitness {
  readonly assessment: Record_frontend_backend_bridge_ReceiverAssessment;
  readonly outbound: Record_frontend_OutboundHttpRequest;
  readonly pathId: RecordId<'BehaviorPath'>;
  readonly call: Record_CallSite;
  readonly operation: Record_Operation;
  readonly receivingApplicationId: RecordId<'Application'>;
  readonly handlerId: RecordId<'Callable'>;
  readonly conditions: readonly RecordId<'SourceSpan'>[];
  readonly evidence: readonly RecordId<'SourceSpan'>[];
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
        kind === 'frontend.HasBrowserBehaviorPath' &&
        records.get(sourceId)?.kind === 'frontend.UserAction'
      ) {
        const links = this.#paths.get(targetId) ?? [];
        links.push({ id, sourceId });
        this.#paths.set(targetId, links);
      }
      if (kind === 'frontend.CanInitiateOutboundRequest')
        this.#add(this.#launches, sourceId, targetId);
      if (kind === 'backend.HasRouteRegistration')
        this.#add(this.#registrations, sourceId, targetId);
      if (kind === 'backend.ExposesHttpOperation') this.#add(this.#operations, sourceId, targetId);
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
      if (assessment.kind !== 'frontend_backend_bridge.ReceiverAssessment') continue;
      const witness = this.#resolve(assessment);
      if (witness === undefined) continue;
      this.#byAssessment.set(assessment.id, witness);
      const uses = this.#byInvocation.get(witness.call.id) ?? [];
      uses.push(witness);
      this.#byInvocation.set(witness.call.id, uses);
    }
  }

  public at(call: RecordId<'CallSite'>): readonly HttpRequestWitness[] {
    return this.#byInvocation.get(call) ?? [];
  }

  public forAssessment(assessment: RecordId): HttpRequestWitness | undefined {
    return this.#byAssessment.get(assessment);
  }

  #resolve(
    assessment: Record_frontend_backend_bridge_ReceiverAssessment,
  ): HttpRequestWitness | undefined {
    const fields = assessment.extensions;
    const [state] = fields?.['frontend_backend_bridge.receiverResolution'] ?? [];
    if (state !== 'resolved') return undefined;
    const outbound = this.#read(fields?.['frontend_backend_bridge.assessedRequest']);
    const application = this.#read(fields?.['frontend_backend_bridge.receivingApplication']);
    const operation = this.#read(fields?.['frontend_backend_bridge.receivingOperation']);
    const path = this.#read(fields?.['frontend_backend_bridge.selectedBrowserPath']);
    if (
      outbound?.kind !== 'frontend.OutboundHttpRequest' ||
      application?.kind !== 'Application' ||
      operation?.kind !== 'Operation' ||
      path?.kind !== 'BehaviorPath'
    )
      return undefined;
    const browserPathAssociations = this.#paths.get(path.id);
    if (browserPathAssociations === undefined) return undefined;
    const registration = [...(this.#registrations.get(application.id) ?? [])]
      .sort()
      .find((id) => this.#operations.get(id)?.has(operation.id));
    if (registration === undefined) return undefined;
    const registrationId = CanonicalIdentity.decodeRecordId(registration);
    const call = this.#read(outbound.extensions?.['frontend.requestCallSite']);
    const reference = this.#read(operation.extensions?.['backend.httpHandlerReference']);
    const handler = this.#read(operation.extensions?.['backend.httpHandlerBinding']);
    const [sendMethod] = outbound.extensions?.['frontend.outboundRequestMethod'] ?? [];
    const [receiveMethod] = operation.extensions?.['backend.httpMethod'] ?? [];
    if (
      call?.kind !== 'CallSite' ||
      sendMethod === undefined ||
      sendMethod !== receiveMethod ||
      reference?.kind !== 'WrittenCallableReference' ||
      handler?.kind !== 'TargetBinding' ||
      handler.referenceId !== reference.id ||
      handler.bindingLevel !== 'implementation' ||
      this.#records.get(handler.callableId)?.kind !== 'Callable'
    )
      return undefined;
    const origin = this.#path(path, outbound.id, call);
    if (origin === undefined) return undefined;
    const evidence = [
      ...new Set([
        ...assessment.evidenceIds,
        ...origin.evidence,
        ...(fields?.['frontend_backend_bridge.requestEvidence'] ?? []),
        ...(fields?.['frontend_backend_bridge.applicationContextEvidence'] ?? []),
        ...(fields?.['frontend_backend_bridge.receivingOperationEvidence'] ?? []),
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
          'backend.HasRouteRegistration',
          application.id,
          registrationId,
        ),
        CanonicalIdentity.associationId(
          'backend.ExposesHttpOperation',
          registrationId,
          operation.id,
        ),
        CanonicalIdentity.associationId(
          'frontend.CanInitiateOutboundRequest',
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
    const conditions = new Set<RecordId<'SourceSpan'>>();
    const evidence = new Set<RecordId<'SourceSpan'>>();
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
          guard?.kind !== 'GuardCondition' ||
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
      if (site?.kind !== 'CallSite' || node.callableId !== site.callerId) return undefined;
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
      if (next?.kind !== 'BehaviorPath') return undefined;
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
  ): RecordId<'TargetBinding'> | 'framework' | undefined {
    if (node.selectedBindingIds.length > 0) {
      return [...node.selectedBindingIds].sort().find((id) => {
        const binding = this.#records.get(id);
        return (
          binding?.kind === 'TargetBinding' &&
          binding.callableId === next.callableId &&
          binding.referenceId === site.targetReferenceId &&
          site.applicableBindingIds.includes(id)
        );
      });
    }

    // Framework wiring can support an immediate continuation without selecting a call target.
    const target = this.#records.get(next.callableId ?? '');
    if (target?.kind !== 'Callable') return undefined;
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
