import type {
  AnalysisRun,
  AssertionSupport,
  Association,
  Association_ImplementedBy,
  AssociationProvenance,
  Coverage,
  FactProvenance,
  Record_AnalysisGap,
  RecordId,
  Record_SourceSpan,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { sirPredicates } from '@narys/semantic-model/domain/generated/sir-pins';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirFactReconciliation } from './sir-fact-reconciliation';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SourceBindingPolicy } from '@narys/semantic-model/domain/source-binding-policy';
import type { EvidenceSpan } from '@narys/semantic-model/domain/source-evidence';
import { AdmissionFields, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';

/** Assertion basis and citations for a checked semantic contribution. */
export type SemanticSupport = Pick<AssertionSupport, 'evidenceIds' | 'contextId'> & {
  readonly basis: 'inferred' | 'source-supported';
};

/** Reconciles permitted contributions onto the immutable structural candidate. */
export class SemanticContributions {
  readonly #existing: ReadonlyMap<string, SirRecord>;
  readonly #added: Map<RecordId, SirRecord> = new Map<RecordId, SirRecord>();
  readonly #claims: FactProvenance[] = [];
  readonly #links: Map<Association['id'], Association>;
  readonly #relationSupport: Map<Association['id'], readonly AssertionSupport[]>;
  readonly #handoffGaps: Set<RecordId<typeof RecordKinds.AnalysisGap>> = new Set<
    RecordId<typeof RecordKinds.AnalysisGap>
  >();
  readonly #sourceVerification: AnalysisRun;
  static readonly #predicates: ReadonlySet<string> = new Set(sirPredicates);
  static readonly #descriptiveNameRule = mapping.fields.find(
    ({ path }) => path === AdmissionFields.DescriptiveName,
  );
  static readonly #descriptionRule = mapping.fields.find(
    ({ path }) => path === AdmissionFields.SemanticDescription,
  );
  static readonly #callBindingRule = mapping.fields.find(
    ({ path }) => path === AdmissionFields.ApplicableBindingIds,
  );
  static readonly #boundCallableRule = mapping.fields.find(
    ({ path, kinds }) =>
      path === AdmissionFields.CallableId &&
      kinds !== '*' &&
      kinds.includes(RecordKinds.TargetBinding),
  );
  static readonly #assessedRequestRule = mapping.extensions.find(
    ({ field }) => field === ExtensionFields.FrontendBackendBridge.AssessedRequest,
  );
  static readonly #receivingOperationRule = mapping.extensions.find(
    ({ field }) => field === ExtensionFields.FrontendBackendBridge.ReceivingOperation,
  );
  readonly #structure: Snapshot;
  readonly #origin: SourceOrigin;
  readonly #producer: AnalysisRun;

  public constructor(structure: Snapshot, origin: SourceOrigin, producer: AnalysisRun) {
    this.#structure = structure;
    this.#origin = origin;
    this.#producer = producer;

    this.#existing = new Map(structure.records.map((record) => [record.id, record]));
    this.#links = new Map(
      structure.associations.map((association) => [association.id, association]),
    );
    this.#relationSupport = new Map(
      structure.provenance.associations.map(({ associationId, supports }) => [
        associationId,
        supports,
      ]),
    );
    this.#sourceVerification = {
      ...producer,
      id: `source-binding-${producer.id}`,
      producer: SourceBindingPolicy.producer,
      producerVersion: SourceBindingPolicy.current,
    };
  }

  /** Establishes a verified source span without giving the semantic producer computational authority. */
  public evidence(span: EvidenceSpan): RecordId<typeof RecordKinds.SourceSpan> {
    const granularity = span.startColumn === undefined ? 'line' : 'column';
    const identity = CanonicalIdentity.spanKey(this.#origin, { ...span, granularity });
    const id = CanonicalIdentity.recordId<typeof RecordKinds.SourceSpan>(this.#origin, identity);
    if (this.#existing.has(id) || this.#added.has(id)) return id;
    const record = {
      ...span,
      fileSha256: CanonicalIdentity.decodeSha256(span.fileSha256),
      id,
      identity,
      granularity,
      kind: RecordKinds.SourceSpan,
      revisionId: this.#structure.sourceRevisionId,
      evidenceIds: [],
    } satisfies Record_SourceSpan;
    this.#added.set(id, record);
    this.#assertions(record, {
      runId: this.#sourceVerification.id,
      basis: 'deterministic',
      evidenceIds: [],
    });
    return id;
  }

  /** Adds an abstraction while reconciling duplicate evidence and descriptive labels. */
  public record(record: SirRecord, support: SemanticSupport): void {
    if (this.#existing.has(record.id))
      throw new SirIntegrityError(record.id, 'Semantic identity collides with structure');
    const { descriptiveName, semanticDescription } = record;
    const intrinsic = this.#intrinsic(record);
    const current = this.#added.get(record.id);
    if (current !== undefined && this.#intrinsicKey(current) !== this.#intrinsicKey(intrinsic))
      throw new SirIntegrityError(record.id, 'Conflicting canonical semantic record');
    this.#added.set(record.id, {
      ...intrinsic,
      evidenceIds: [...new Set([...(current?.evidenceIds ?? []), ...record.evidenceIds])].sort(),
    });
    this.#assertions(intrinsic, { ...support, runId: this.#producer.id });
    if (descriptiveName !== undefined)
      this.#descriptiveFact(
        record.id,
        descriptiveName,
        support,
        SemanticContributions.#descriptiveNameRule,
      );
    if (semanticDescription !== undefined && record.kind !== RecordKinds.WorkflowDefinition)
      this.describe(record.id, semanticDescription, support);
  }

  /** Adds evidence-backed meaning independently of the source and display names. */
  public describe(subject: RecordId, description: string, support: SemanticSupport): void {
    this.#descriptiveFact(subject, description, support, SemanticContributions.#descriptionRule);
  }

  #descriptiveFact(
    subject: RecordId,
    description: string,
    support: SemanticSupport,
    rule: (typeof mapping.fields)[number] | undefined,
  ): void {
    if (
      rule?.datatype !== 'http://www.w3.org/2001/XMLSchema#string' ||
      !SemanticContributions.#registered(rule.predicate)
    )
      throw new SirIntegrityError(subject, 'Missing a registered descriptive predicate');
    this.#claims.push({
      subjectId: subject,
      predicateIri: rule.predicate,
      object: { kind: 'literal', datatype: rule.datatype, value: description },
      supports: [{ ...support, basis: 'inferred', runId: this.#producer.id }],
    });
  }

  /** Preserves distinct support even when multiple findings establish one association. */
  public associate(relationship: Association, support: SemanticSupport): void {
    this.#associate(relationship, { ...support, runId: this.#producer.id });
  }

  /** Retains the exact pinned evidence for one implementation established by source analysis. */
  public associateImplementation(
    relationship: Association_ImplementedBy,
    evidenceIds: SemanticSupport['evidenceIds'],
  ): void {
    this.#associate(relationship, {
      basis: 'source-supported',
      evidenceIds,
      runId: this.#sourceVerification.id,
    });
  }

  #associate(relationship: Association, support: AssertionSupport): void {
    this.#links.set(relationship.id, relationship);
    this.#relationSupport.set(
      relationship.id,
      SirFactReconciliation.combineSupports([
        ...(this.#relationSupport.get(relationship.id) ?? []),
        support,
      ]),
    );
  }

  /** Adds support to the two links of a compiler-established invocation. */
  public corroborateInvocation(
    callId: RecordId<typeof RecordKinds.CallSite>,
    bindingId: RecordId,
    support: SemanticSupport,
  ): void {
    const call = this.#existing.get(callId);
    const binding = this.#existing.get(bindingId);
    if (
      call?.kind !== RecordKinds.CallSite ||
      binding?.kind !== RecordKinds.TargetBinding ||
      binding.contextId !== undefined ||
      binding.referenceId !== call.targetReferenceId ||
      !call.applicableBindingIds.includes(binding.id)
    ) {
      throw new SirIntegrityError(
        callId,
        'Invocation support requires an established call binding',
      );
    }
    for (const [subjectId, rule, value] of [
      [call.id, SemanticContributions.#callBindingRule, binding.id],
      [binding.id, SemanticContributions.#boundCallableRule, binding.callableId],
    ] as const) {
      this.#corroborateLink(subjectId, rule, value, support);
    }
  }

  /** Adds support to the existing request and receiver links of a checked assessment. */
  public corroborateRequest(
    assessmentId: RecordId<typeof RecordKinds.FrontendBackendBridge.ReceiverAssessment>,
    support: SemanticSupport,
  ): void {
    const record = this.#existing.get(assessmentId);
    const fields =
      record?.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment
        ? record.extensions
        : undefined;
    const [request] = fields?.[ExtensionFields.FrontendBackendBridge.AssessedRequest] ?? [];
    const [operation] = fields?.[ExtensionFields.FrontendBackendBridge.ReceivingOperation] ?? [];
    if (
      fields?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution]?.[0] !== 'resolved' ||
      request === undefined ||
      operation === undefined
    )
      throw new SirIntegrityError(assessmentId, 'HTTP support requires an established receiver');
    this.#corroborateLink(
      assessmentId,
      SemanticContributions.#assessedRequestRule,
      request,
      support,
    );
    this.#corroborateLink(
      assessmentId,
      SemanticContributions.#receivingOperationRule,
      operation,
      support,
    );
  }

  #corroborateLink(
    subjectId: RecordId,
    rule:
      | { readonly predicate: string; readonly datatype: string | null; readonly inverse?: boolean }
      | undefined,
    value: RecordId,
    support: SemanticSupport,
  ): void {
    if (
      rule?.datatype !== null ||
      rule.inverse ||
      !SemanticContributions.#registered(rule.predicate)
    )
      throw new SirIntegrityError(subjectId, 'Missing a registered link predicate');
    this.#claims.push({
      subjectId,
      predicateIri: rule.predicate,
      object: { kind: 'iri', value },
      supports: [{ ...support, runId: this.#producer.id }],
    });
  }

  /** Records a withheld conclusion for its admitted subject or the source revision. */
  public gap(
    reason: string,
    evidenceIds: SemanticSupport['evidenceIds'],
    subjectId: Record_AnalysisGap['subjectId'] = this.#structure.sourceRevisionId,
  ): RecordId<typeof RecordKinds.AnalysisGap> | undefined {
    const cited =
      evidenceIds.length > 0
        ? evidenceIds
        : (this.#added.get(subjectId)?.evidenceIds ??
          this.#structure.records.flatMap((record) =>
            record.kind === RecordKinds.SourceModule ? record.evidenceIds : [],
          ));
    const scope = [...new Set(cited)].sort();
    if (scope.length === 0) return;
    const identity = {
      policy: 'contextual-finding' as const,
      key: CanonicalIdentity.serialize([subjectId, 'semantic-gap', reason, scope], 'preserve'),
    };
    const id = CanonicalIdentity.recordId<typeof RecordKinds.AnalysisGap>(this.#origin, identity);
    this.record(
      { id, kind: RecordKinds.AnalysisGap, subjectId, reason, identity, evidenceIds: scope },
      { basis: 'inferred', evidenceIds: scope },
    );
    return id;
  }

  /** Retains the same gap under semantic and durable-work coverage. */
  public workHandoffGap(reason: string, evidenceIds: SemanticSupport['evidenceIds']): void {
    const gap = this.gap(reason, evidenceIds);
    if (gap !== undefined) this.#handoffGaps.add(gap);
  }

  /** Reconstructs a valid draft from canonical records and exactly supported assertions. */
  public finish(ontology: Snapshot['ontology']): SirDraft {
    const labelPredicate = SemanticContributions.#descriptiveNameRule?.predicate;
    const descriptionPredicate = SemanticContributions.#descriptionRule?.predicate;
    const reconcile = new SirFactReconciliation(
      new Set([labelPredicate, descriptionPredicate].filter((value) => value !== undefined)),
    );
    let result = reconcile.reconcile(this.#structure.provenance.facts, this.#claims);
    for (const { reason } of result.withheld) this.gap(reason, []);
    if (result.withheld.length > 0)
      result = reconcile.reconcile(this.#structure.provenance.facts, this.#claims);
    const names = this.#textValues(result.facts, labelPredicate);
    const descriptions = this.#textValues(result.facts, descriptionPredicate);
    const records = [...this.#structure.records, ...this.#added.values()].map((record) => {
      const name = names.get(record.id);
      const description = descriptions.get(record.id);
      return {
        ...record,
        ...(name === undefined ? {} : { descriptiveName: name }),
        ...(description === undefined ? {} : { semanticDescription: description }),
      };
    });
    const associations: AssociationProvenance[] = [...this.#links.keys()].map((associationId) => ({
      associationId,
      supports: this.#relationSupport.get(associationId) ?? [],
    }));
    const { snapshotId: previous, ...base } = this.#structure;
    if (previous !== CanonicalIdentity.snapshotId(base))
      throw new SirIntegrityError(previous, 'Structural candidate changed before binding');
    const body = {
      ...base,
      ontology,
      records,
      associations: [...this.#links.values()],
      coverage: this.#coverage(),
      provenance: {
        ...base.provenance,
        runs: [...base.provenance.runs, this.#sourceVerification, this.#producer],
        facts: result.facts,
        associations,
      },
    } as const satisfies Omit<Snapshot, 'snapshotId'>;
    return SirDraft.reconstruct({ ...body, snapshotId: CanonicalIdentity.snapshotId(body) });
  }

  #coverage(): readonly Coverage[] {
    const semantic = new Map<Coverage['subjectId'], Coverage>();
    const handoffs = new Map<Coverage['subjectId'], Coverage>();
    const subjectId = this.#structure.sourceRevisionId;
    semantic.set(subjectId, {
      subjectId,
      analysis: 'semantics',
      status: 'not-assessed',
      gapIds: [],
    });
    for (const entry of this.#structure.coverage) {
      if (entry.analysis === 'semantics') semantic.set(entry.subjectId, entry);
      if (entry.analysis === 'background_work_and_events') handoffs.set(entry.subjectId, entry);
    }
    const gaps = new Map<Coverage['subjectId'], Set<RecordId<typeof RecordKinds.AnalysisGap>>>();
    for (const record of this.#added.values()) {
      if (record.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff) {
        handoffs.set(record.id, {
          subjectId: record.id,
          analysis: 'background_work_and_events',
          status: 'complete',
          gapIds: [],
        });
      }
      if (record.kind !== RecordKinds.AnalysisGap) continue;
      const ids = gaps.get(record.subjectId) ?? new Set(semantic.get(record.subjectId)?.gapIds);
      ids.add(record.id);
      gaps.set(record.subjectId, ids);
    }
    for (const [subjectId, ids] of gaps) {
      semantic.set(subjectId, {
        subjectId,
        analysis: 'semantics',
        status: 'partial',
        gapIds: [...ids],
      });
    }
    if (this.#handoffGaps.size > 0) {
      handoffs.set(subjectId, {
        subjectId,
        analysis: 'background_work_and_events',
        status: 'partial',
        gapIds: [...new Set([...(handoffs.get(subjectId)?.gapIds ?? []), ...this.#handoffGaps])],
      });
    }
    return [
      ...this.#structure.coverage.filter(
        ({ analysis }) => analysis !== 'semantics' && analysis !== 'background_work_and_events',
      ),
      ...semantic.values(),
      ...handoffs.values(),
    ];
  }

  #textValues(facts: readonly FactProvenance[], predicate: string | undefined) {
    return new Map(
      facts.flatMap(({ subjectId, predicateIri, object }) =>
        predicateIri === predicate && object.kind === 'literal' && typeof object.value === 'string'
          ? [[subjectId, object.value] as const]
          : [],
      ),
    );
  }

  #assertions(record: SirRecord, support: AssertionSupport): void {
    for (const { subject, predicate, object } of SirRdfStatements.assertedBy({
      ...this.#structure,
      records: [record],
      associations: [],
    })) {
      if (!SemanticContributions.#registered(predicate))
        throw new SirIntegrityError(subject, 'Unregistered semantic predicate');
      this.#claims.push({
        subjectId: CanonicalIdentity.decodeRecordId(subject),
        predicateIri: predicate,
        object,
        supports: [support],
      });
    }
  }

  #intrinsicKey(record: SirRecord): string {
    return CanonicalIdentity.serialize({ ...record, descriptiveName: null, evidenceIds: [] });
  }

  #intrinsic(record: SirRecord): SirRecord {
    const body = { ...record };
    delete body.descriptiveName;
    if (body.kind !== RecordKinds.WorkflowDefinition) delete body.semanticDescription;
    return body;
  }

  static #registered(predicate: string): predicate is FactProvenance['predicateIri'] {
    return SemanticContributions.#predicates.has(predicate);
  }
}
