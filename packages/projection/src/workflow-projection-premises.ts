import type {
  AssertionSupport,
  Context,
  Record_WorkflowTransition,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  HttpRequestWitnesses,
  type HttpRequestWitness,
} from '@narys/semantic-model/domain/http-request-witnesses';
import { ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructureFactSet } from './projection-facts';
import type { RelationshipKnowledge } from './projection-relations';

/** Describes the selections that can establish the complete known workflow. */
export type WorkflowContextEligibility =
  | { readonly kind: 'global' }
  | { readonly kind: 'qualified'; readonly ids: readonly string[] }
  | { readonly kind: 'unavailable' };

/** Identifies the canonical records used by workflow navigation and evidence inspection. */
export class WorkflowProjectionPremises {
  readonly #records: Map<string, SirRecord> = new Map<string, SirRecord>();
  readonly #entries: Map<string, string[]> = new Map<string, string[]>();
  readonly #support: Map<string, (readonly AssertionSupport[])[]> = new Map<
    string,
    (readonly AssertionSupport[])[]
  >();
  readonly #associations: ReadonlySet<string>;
  #requests: HttpRequestWitnesses | undefined;
  readonly #facts: StructureFactSet;

  public constructor(facts: StructureFactSet) {
    this.#facts = facts;

    this.#associations = new Set(facts.associations.map(({ id }) => id));
    for (const record of facts.records) {
      this.#records.set(record.id, record);
      if (
        record.kind !== RecordKinds.WorkflowStep &&
        record.kind !== RecordKinds.WorkflowTransition
      )
        continue;
      const entries = this.#entries.get(record.workflowId) ?? [];
      entries.push(record.id);
      this.#entries.set(record.workflowId, entries);
    }
    for (const { subjectId, supports } of facts.provenance.facts) {
      const required = this.#support.get(subjectId) ?? [];
      required.push(supports);
      this.#support.set(subjectId, required);
    }
    for (const { associationId, supports } of facts.provenance.associations)
      this.#support.set(associationId, [supports]);
  }

  /** Finds definitions with evidence from the primary revision for the workflow index. */
  public static definitions(
    records: ReadonlyMap<string, SirRecord>,
    primaryRevisionId: string,
  ): readonly string[] {
    return [...records.values()].flatMap((record) =>
      record.kind === RecordKinds.WorkflowDefinition &&
      record.evidenceIds.some((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan && span.revisionId === primaryRevisionId;
      })
        ? [record.id]
        : [],
    );
  }

  /** Includes every known step, transition and recursively referenced witness. */
  public required(workflowId: string): ReadonlySet<string> | undefined {
    const pending = new Set([workflowId, ...(this.#entries.get(workflowId) ?? [])]);
    for (const id of pending) {
      const record = this.#records.get(id);
      if (record?.kind === RecordKinds.WorkflowTransition) {
        const premises = this.transition(record);
        if (premises === undefined) return undefined;
        for (const link of premises) pending.add(link);
      } else if (record !== undefined) {
        for (const link of WorkflowProjectionPremises.links(record)) pending.add(link);
      }
    }
    return [...pending].every((id) => this.#records.has(id) || this.#associations.has(id))
      ? pending
      : undefined;
  }

  /** Finds single admitted contexts that independently satisfy all required premises. */
  public eligibility(
    workflowId: string,
    contexts: readonly Context[],
    routeWitnesses: readonly string[],
  ): WorkflowContextEligibility {
    const allowed = new Set(
      contexts.filter(({ kind }) => kind === 'application-resolution').map(({ id }) => id),
    );
    const required = this.required(workflowId);
    if (required === undefined) return { kind: 'unavailable' };
    let candidates = this.#commonContexts(new Set([...required, ...routeWitnesses]), allowed);
    for (const id of required) {
      const transition = this.#records.get(id);
      if (
        transition?.kind !== RecordKinds.WorkflowTransition ||
        transition.progressionKind !== 'request'
      )
        continue;
      const request = this.#httpWitness(transition);
      if (request === undefined) return { kind: 'unavailable' };
      const alternativeContexts = new Set<string>();
      let global = false;
      for (const { id, sourceId } of request.browserPathAssociations) {
        const options = this.#commonContexts([id, sourceId], allowed);
        if (options === undefined) {
          global = true;
          break;
        }
        for (const option of options) alternativeContexts.add(option);
      }
      if (!global) candidates = this.#intersect(candidates, [...alternativeContexts], allowed);
    }
    if (candidates?.size === 0) return { kind: 'unavailable' };
    return candidates === undefined
      ? { kind: 'global' }
      : { kind: 'qualified', ids: [...candidates].sort() };
  }

  #commonContexts(
    premises: Iterable<string>,
    allowed: ReadonlySet<string>,
  ): Set<string> | undefined {
    let candidates: Set<string> | undefined;
    for (const id of premises) {
      const contextId = this.#records.get(id)?.contextId;
      if (contextId !== undefined) candidates = this.#intersect(candidates, [contextId], allowed);
      for (const supports of this.#support.get(id) ?? []) {
        if (supports.some((support) => support.contextId === undefined)) continue;
        const ids = supports.flatMap((support) =>
          support.contextId === undefined ? [] : [support.contextId],
        );
        candidates = this.#intersect(candidates, ids, allowed);
      }
      if (candidates?.size === 0) break;
    }
    return candidates;
  }

  #intersect(
    candidates: ReadonlySet<string> | undefined,
    ids: readonly string[],
    allowed: ReadonlySet<string>,
  ): Set<string> {
    return new Set(ids.filter((id) => (candidates ?? allowed).has(id)));
  }

  /** Preserves the applicable qualification of a transition and its canonical support. */
  public static contextIds(
    transition: Record_WorkflowTransition,
    knowledge: Pick<RelationshipKnowledge, 'records' | 'contexts'> | undefined,
    premises: readonly string[] = [],
  ): readonly string[] {
    const ids = new Set([transition.id, ...this.links(transition), ...premises]);
    const qualified = new Set<string>();
    if (knowledge !== undefined) {
      for (const id of ids) {
        const contextId = knowledge.records.get(id)?.contextId;
        if (contextId !== undefined) qualified.add(contextId);
        for (const support of knowledge.contexts(id)) qualified.add(support);
      }
    }
    if (transition.contextId !== undefined) qualified.add(transition.contextId);
    return [...qualified].sort();
  }

  /** Resolves the progression premises and any browser actions that apply to the scene. */
  public transition(
    transition: Record_WorkflowTransition,
    allows?: (id: string) => boolean,
  ): readonly string[] | undefined {
    const links = WorkflowProjectionPremises.links(transition);
    if (transition.progressionKind !== 'request') {
      const witness = this.#records.get(transition.witnessId);
      return witness === undefined
        ? undefined
        : [...links, ...WorkflowProjectionPremises.links(witness)];
    }
    const request = this.#httpWitness(transition);
    if (request === undefined) return undefined;
    const actions =
      allows === undefined
        ? []
        : request.browserPathAssociations.flatMap(({ id, sourceId }) =>
            allows(id) && allows(sourceId) ? [id, sourceId] : [],
          );
    if (allows !== undefined && actions.length === 0) return undefined;
    return [...links, ...request.premiseIds, ...request.routeAssociations, ...actions];
  }

  #httpWitness(transition: Record_WorkflowTransition): HttpRequestWitness | undefined {
    this.#requests ??= new HttpRequestWitnesses(
      this.#records,
      this.#facts.associations,
      this.#facts.provenance,
    );
    return this.#requests.forAssessment(transition.witnessId);
  }

  /** Returns the exact references that prove one canonical workflow record. */
  public static links(record: SirRecord): readonly RecordId[] {
    if (record.kind === RecordKinds.WorkflowDefinition)
      return [record.scopeId, ...record.entryStepIds];
    if (record.kind === RecordKinds.WorkflowStep) return [record.workflowId, record.participantId];
    if (record.kind === RecordKinds.TargetBinding) return [record.referenceId, record.callableId];
    if (record.kind === RecordKinds.WorkflowTransition)
      return [
        record.workflowId,
        record.fromStepId,
        record.toStepId,
        record.witnessId,
        ...record.conditionEvidenceIds,
        ...(record.invocationId === undefined ? [] : [record.invocationId]),
      ];
    if (record.kind === RecordKinds.BehaviorPath)
      return record.nextPathId === undefined ? [] : [record.nextPathId];
    if (record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment)
      return WorkflowProjectionPremises.#extensions(record.extensions, [
        ExtensionFields.FrontendBackendBridge.AssessedRequest,
        ExtensionFields.FrontendBackendBridge.ReceivingApplication,
        ExtensionFields.FrontendBackendBridge.ReceivingOperation,
        ExtensionFields.FrontendBackendBridge.SelectedBrowserPath,
      ]);
    if (record.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff)
      return WorkflowProjectionPremises.#extensions(record.extensions, [
        ExtensionFields.BackgroundWorkAndEvents.HandoffAdmission,
        ExtensionFields.BackgroundWorkAndEvents.HandoffDefinition,
        ExtensionFields.BackgroundWorkAndEvents.HandoffHandler,
        ExtensionFields.BackgroundWorkAndEvents.HandoffMediator,
        ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite,
        ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite,
        ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationEvidence,
        ExtensionFields.BackgroundWorkAndEvents.HandoffEligibilityEvidence,
      ]);
    return [];
  }

  static #extensions(
    fields: Readonly<Record<string, readonly string[]>> | undefined,
    keys: readonly string[],
  ): RecordId[] {
    return keys
      .flatMap((key) => fields?.[key] ?? [])
      .map((id) => CanonicalIdentity.decodeRecordId(id));
  }
}
