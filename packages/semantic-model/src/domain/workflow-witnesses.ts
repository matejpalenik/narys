import type {
  Association,
  Context,
  Record_CallSite,
  Record_ControlFlowTransition,
  Record_TargetBinding,
  Record_WorkflowStep,
  Record_WorkflowTransition,
  RecordId,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { HttpRequestWitnesses, type HttpRequestWitness } from './http-request-witnesses';
import { SirControlFlow } from './sir-control-flow';
import type { EvidenceSpan } from './source-evidence';

type StaticHandoff = Extract<
  SirRecord,
  { kind: typeof RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff }
>;

/** Checks exact canonical participants and witnesses for possible workflow progression. */
export class WorkflowWitnesses {
  readonly #implementations: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #admissions: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #handlers: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #handoffIngress: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #contexts: ReadonlyMap<string, Context>;
  #ingressCalls:
    ReadonlyMap<RecordId<typeof RecordKinds.SourceSpan>, readonly Record_CallSite[]> | undefined;
  #requests: HttpRequestWitnesses | undefined;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #associations: readonly Association[];
  readonly #provenance: Snapshot['provenance'];
  readonly #verifiedSpans: ReadonlyMap<RecordId<typeof RecordKinds.SourceSpan>, EvidenceSpan>;

  public constructor(
    records: ReadonlyMap<string, SirRecord>,
    associations: readonly Association[],
    provenance: Snapshot['provenance'],
    verifiedSpans: ReadonlyMap<RecordId<typeof RecordKinds.SourceSpan>, EvidenceSpan> = new Map(),
    contexts: readonly Context[] = [],
  ) {
    this.#records = records;
    this.#associations = associations;
    this.#provenance = provenance;
    this.#verifiedSpans = verifiedSpans;

    this.#contexts = new Map(contexts.map((context) => [context.id, context]));
    for (const relation of associations) {
      if (relation.kind === AssociationKinds.ImplementedBy)
        this.#add(this.#implementations, relation.sourceId, relation.targetId);
      if (relation.kind === AssociationKinds.BackgroundWorkAndEvents.HasAdmissionCallSite)
        this.#add(this.#admissions, relation.sourceId, relation.targetId);
      if (relation.kind === AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable)
        this.#add(this.#handlers, relation.sourceId, relation.targetId);
    }
    if (this.#contexts.size > 0) {
      for (const record of records.values()) {
        if (record.kind === RecordKinds.WorkflowTransition && record.progressionKind === 'handoff')
          this.establishHandoff(record);
      }
    }
  }

  /** Makes the exact dispatch of a supported handoff available as workflow ingress. */
  public establishHandoff(transition: Record_WorkflowTransition): void {
    if (transition.progressionKind !== 'handoff' || !this.accepts(transition)) return;
    const witness = this.#records.get(transition.witnessId);
    if (witness?.kind !== RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff) return;
    const [dispatch] =
      witness.extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite] ?? [];
    if (dispatch !== undefined && this.#records.get(dispatch)?.kind === RecordKinds.CallSite)
      this.#add(this.#handoffIngress, transition.workflowId, dispatch);
  }

  public static participant(record: SirRecord): boolean {
    return (
      'placement' in record ||
      record.kind === RecordKinds.Callable ||
      record.kind === RecordKinds.Operation ||
      record.kind === RecordKinds.BehaviorGroup ||
      record.kind === RecordKinds.CallSite ||
      record.kind === RecordKinds.BackgroundWorkAndEvents.WorkDefinition ||
      record.kind === RecordKinds.BackgroundWorkAndEvents.WorkHandler
    );
  }

  public accepts(transition: Record_WorkflowTransition): boolean {
    const from = this.#records.get(transition.fromStepId);
    const to = this.#records.get(transition.toStepId);
    const witness = this.#records.get(transition.witnessId);
    if (
      from?.kind !== RecordKinds.WorkflowStep ||
      to?.kind !== RecordKinds.WorkflowStep ||
      from.workflowId !== transition.workflowId ||
      to.workflowId !== transition.workflowId
    )
      return false;
    if (transition.progressionKind === 'invocation') {
      const call =
        transition.invocationId === undefined
          ? undefined
          : this.#records.get(transition.invocationId);
      return (
        witness !== undefined &&
        call?.kind === RecordKinds.CallSite &&
        this.invocation(from, to, call)?.id === witness.id &&
        transition.contextId === witness.contextId
      );
    }
    if (transition.invocationId !== undefined) return false;
    if (transition.progressionKind === 'local')
      return witness?.kind === RecordKinds.ControlFlowTransition && this.local(from, to, witness);
    if (transition.progressionKind === 'request') {
      const request = this.request(from, to, transition.witnessId);
      return (
        request !== undefined &&
        transition.contextId === undefined &&
        request.conditions.length === transition.conditionEvidenceIds.length &&
        request.conditions.every((id) => transition.conditionEvidenceIds.includes(id))
      );
    }
    if (transition.progressionKind === 'handoff')
      return (
        witness?.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff &&
        this.handoff(from, to, witness)
      );
    return false;
  }

  public request(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    assessment: RecordId,
  ): HttpRequestWitness | undefined {
    this.#requests ??= new HttpRequestWitnesses(
      this.#records,
      this.#associations,
      this.#provenance,
    );
    const request = this.#requests.forAssessment(assessment);
    if (
      request === undefined ||
      !this.encompasses(from.participantId, request.call.id) ||
      (to.participantId !== request.operation.id &&
        !this.encompasses(to.participantId, request.handlerId))
    )
      return undefined;
    const handler = this.#records.get(request.handlerId);
    return handler?.kind === RecordKinds.Callable &&
      this.#overlaps(request.call.evidenceIds, this.#span(from.occurrenceSpanId)) &&
      this.#overlaps(handler.evidenceIds, this.#span(to.occurrenceSpanId))
      ? request
      : undefined;
  }

  #overlaps(
    ids: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    occurrence: EvidenceSpan | undefined,
  ): boolean {
    if (occurrence === undefined) return false;
    return ids.some((id) => {
      const evidence = this.#span(id);
      return (
        evidence !== undefined &&
        evidence.path === occurrence.path &&
        evidence.startByte < occurrence.endByteExclusive &&
        occurrence.startByte < evidence.endByteExclusive
      );
    });
  }

  public invocation(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    call: Record_CallSite,
  ): Record_TargetBinding | undefined {
    if (!this.encompasses(from.participantId, call.id)) return undefined;
    const targetOccurrence = this.#span(to.occurrenceSpanId);
    const target = this.#records.get(to.participantId);
    if (
      targetOccurrence !== undefined &&
      target?.kind === RecordKinds.Callable &&
      !this.#coversOccurrence(target.evidenceIds, targetOccurrence) &&
      !this.#coversOccurrence(call.evidenceIds, targetOccurrence)
    )
      return undefined;
    const possible = call.applicableBindingIds
      .map((id) => this.#records.get(id))
      .filter(
        (record): record is Record_TargetBinding =>
          record?.kind === RecordKinds.TargetBinding &&
          record.referenceId === call.targetReferenceId &&
          this.encompasses(to.participantId, record.callableId) &&
          this.#applies(record, from.workflowId),
      );
    const implementation = possible.filter(({ bindingLevel }) => bindingLevel === 'implementation');
    const candidates = implementation.length === 0 ? possible : implementation;
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #applies(
    binding: Record_TargetBinding,
    workflowId: RecordId<typeof RecordKinds.WorkflowDefinition>,
  ): boolean {
    if (binding.contextId === undefined) return true;
    const context = this.#contexts.get(binding.contextId);
    const definition = this.#records.get(workflowId);
    if (
      context?.kind !== 'application-resolution' ||
      definition?.kind !== RecordKinds.WorkflowDefinition
    )
      return false;
    if (this.#ingressCalls === undefined) {
      const bySpan = new Map<RecordId<typeof RecordKinds.SourceSpan>, Record_CallSite[]>();
      const ingress = new Set(
        [...this.#contexts.values()].flatMap(({ evidenceIds }) => evidenceIds),
      );
      for (const candidate of this.#records.values()) {
        if (candidate.kind !== RecordKinds.CallSite) continue;
        for (const id of candidate.evidenceIds) {
          if (!ingress.has(id)) continue;
          const sites = bySpan.get(id) ?? [];
          sites.push(candidate);
          bySpan.set(id, sites);
        }
      }
      this.#ingressCalls = bySpan;
    }
    const calls = context.evidenceIds
      .filter((id) => binding.evidenceIds.includes(id))
      .flatMap((id) => this.#ingressCalls?.get(id) ?? []);
    const dispatch = this.#handoffIngress.get(workflowId);
    if (dispatch !== undefined && calls.some(({ id }) => dispatch.has(id))) return true;
    return definition.entryStepIds.some((id) => {
      const entry = this.#records.get(id);
      return (
        entry?.kind === RecordKinds.WorkflowStep &&
        calls.some((site) => this.encompasses(entry.participantId, site.id))
      );
    });
  }

  public local(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    witness: Record_ControlFlowTransition,
  ): boolean {
    return (
      this.encompasses(from.participantId, witness.sourceId) &&
      this.encompasses(to.participantId, witness.targetId)
    );
  }

  public handoff(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    witness: StaticHandoff,
  ): boolean {
    const extensions = witness.extensions;
    const [admission] =
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffAdmission] ?? [];
    const [claim] = extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite] ?? [];
    const [handler] = extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffHandler] ?? [];
    const [dispatch] =
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite] ?? [];
    const admissionSites = admission === undefined ? undefined : this.#admissions.get(admission);
    if (admissionSites === undefined || claim === undefined) return false;
    const sharedDispatch = dispatch !== undefined && admissionSites.has(dispatch);
    const continued = this.#continuedResult(from, to, witness, admissionSites, sharedDispatch);
    if (continued !== undefined) return continued;
    const implementedHandler =
      handler !== undefined &&
      [...(this.#handlers.get(handler) ?? [])].some((callable) =>
        this.encompasses(to.participantId, callable),
      );
    return (
      [...admissionSites].some((site) => this.encompasses(from.participantId, site)) &&
      (this.encompasses(to.participantId, claim) ||
        to.participantId === handler ||
        implementedHandler)
    );
  }

  #continuedResult(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    witness: StaticHandoff,
    admissionSites: ReadonlySet<string>,
    sharedDispatch: boolean,
  ): boolean | undefined {
    const extensions = witness.extensions;
    const admission = this.#records.get(
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffAdmission]?.[0] ?? '',
    );
    const definition = this.#records.get(
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffDefinition]?.[0] ?? '',
    );
    const handler = this.#records.get(
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffHandler]?.[0] ?? '',
    );
    const claim = this.#records.get(
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite]?.[0] ?? '',
    );
    const dispatch = this.#records.get(
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite]?.[0] ?? '',
    );
    if (
      admission?.kind !== RecordKinds.BackgroundWorkAndEvents.WorkAdmission ||
      definition?.kind !== RecordKinds.BackgroundWorkAndEvents.WorkDefinition ||
      handler?.kind !== RecordKinds.BackgroundWorkAndEvents.WorkHandler ||
      claim?.kind !== RecordKinds.CallSite
    )
      return sharedDispatch ? false : undefined;
    const correlation =
      extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationEvidence] ?? [];
    const results = admission.evidenceIds.filter(
      (id) => definition.evidenceIds.includes(id) && !correlation.includes(id),
    );
    const sites = [...admissionSites].flatMap((id) => {
      const call = this.#records.get(id);
      return call?.kind === RecordKinds.CallSite ? [call] : [];
    });
    // A literal scheduling callback supplies its exact work result inside the admission call.
    const scheduled = new Map(
      sites.flatMap((site) => {
        const owned = results.filter((id) => {
          const span = this.#span(id);
          return span !== undefined && this.#coversOccurrence(site.evidenceIds, span);
        });
        return owned.length === 0 ? [] : [[site.id, owned] as const];
      }),
    );
    if (!sharedDispatch && scheduled.size === 0) return undefined;
    const fromSpan = this.#span(from.occurrenceSpanId);
    const toSpan = this.#span(to.occurrenceSpanId);
    if (fromSpan === undefined || toSpan === undefined) return false;
    const handledBy = [...(this.#handlers.get(handler.id) ?? [])];
    const fromAdmission = sites.some(
      (site) =>
        this.encompasses(from.participantId, site.id) &&
        (!scheduled.has(site.id) || from.participantId === site.id) &&
        this.#coversOccurrence(site.evidenceIds, fromSpan),
    );
    const fromQualifiedResult =
      sharedDispatch &&
      handledBy.some((callable) => this.encompasses(from.participantId, callable)) &&
      this.#coversOccurrence(results, fromSpan);
    const fromScheduledResult = [...scheduled].some(
      ([site, outputs]) =>
        this.encompasses(from.participantId, site) && this.#coversOccurrence(outputs, fromSpan),
    );
    const toClaim =
      this.encompasses(to.participantId, claim.id) &&
      this.#coversOccurrence(claim.evidenceIds, toSpan);
    const resumption =
      sharedDispatch && dispatch?.kind === RecordKinds.CallSite && scheduled.has(dispatch.id);
    const outcomes = resumption
      ? handler.evidenceIds.filter((id) => !dispatch.evidenceIds.includes(id))
      : handler.evidenceIds;
    const toQualifiedHandler =
      (to.participantId === handler.id ||
        handledBy.some((callable) => this.encompasses(to.participantId, callable))) &&
      this.#coversOccurrence(outcomes, toSpan);
    const toResumedCallback =
      resumption &&
      this.encompasses(to.participantId, dispatch.id) &&
      this.#coversOccurrence(outcomes, toSpan);
    return (
      (fromAdmission || fromQualifiedResult || fromScheduledResult) &&
      (toClaim || toQualifiedHandler || toResumedCallback)
    );
  }

  /** Determines whether a verified occurrence belongs to the source participant. */
  public encompasses(participantId: RecordId, occurrenceId: string): boolean {
    if (participantId === occurrenceId) return true;
    const participant = this.#records.get(participantId);
    const target = this.#records.get(occurrenceId);
    if (participant === undefined || target === undefined) return false;
    const owner = 'ownerId' in target ? target.ownerId : undefined;
    const caller = target.kind === RecordKinds.CallSite ? target.callerId : undefined;
    if (participant.kind === RecordKinds.Callable) return participant.id === (caller ?? owner);
    if (participant.kind === RecordKinds.Operation) {
      const implementation = this.#implementations.get(participant.id);
      return implementation?.has(caller ?? owner ?? target.id) ?? false;
    }
    if (participant.kind === RecordKinds.BehaviorGroup) {
      return participant.memberIds.some(
        (member) =>
          member === target.id || SirControlFlow.contains(this.#records, member, target.id),
      );
    }
    return SirControlFlow.contains(this.#records, participant.id, target.id);
  }

  #add(map: Map<string, Set<string>>, source: string, target: string): void {
    const links = map.get(source) ?? new Set();
    links.add(target);
    map.set(source, links);
  }

  #span(id: RecordId<typeof RecordKinds.SourceSpan>): EvidenceSpan | undefined {
    const record = this.#records.get(id);
    return record?.kind === RecordKinds.SourceSpan ? record : this.#verifiedSpans.get(id);
  }

  #coversOccurrence(
    ids: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    occurrence: EvidenceSpan,
  ): boolean {
    return ids.some((id) => {
      const evidence = this.#span(id);
      return (
        evidence !== undefined &&
        evidence.path === occurrence.path &&
        ((evidence.startByte <= occurrence.startByte &&
          evidence.endByteExclusive >= occurrence.endByteExclusive) ||
          (occurrence.startColumn === undefined &&
            evidence.startLine <= occurrence.startLine &&
            evidence.endLine >= occurrence.endLine))
      );
    });
  }
}
