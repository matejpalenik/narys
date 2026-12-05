import type {
  AnalysisRun,
  Association,
  AssociationProvenance,
  FactProvenance,
  RecordId,
  SirRecord,
  Snapshot,
} from '../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity } from './canonical-identity';
import type { AnalysisLimitation } from './extraction-run';
import {
  type FactProposalBatch,
  type FactTaskGrant,
  SemanticProposalRejection,
} from './fact-proposals';
import mapping from './generated/admission-mapping.json';
import { SirDraft } from './sir-draft';
import { SirFactReconciliation } from './sir-fact-reconciliation';
import { SirIntegrityError } from './sir-integrity-error';
import { SirSemanticBoundaries } from './sir-semantic-boundaries';
import { SirRdfStatements } from './sir-rdf-statements';
import { sirPredicates } from './generated/sir-pins';

type EvidenceId = RecordId<'SourceSpan'>;
const nameRule = mapping.fields.find(({ path }) => path === 'descriptiveName');
const datatype = 'http://www.w3.org/2001/XMLSchema#string';
const predicates: ReadonlySet<string> = new Set(sirPredicates);

/** Links each task-local subject to its own permitted evidence handles. */
interface SemanticNamingHandles {
  readonly records: readonly {
    readonly handle: string;
    readonly recordId: RecordId;
    readonly evidenceHandles: readonly string[];
  }[];
  readonly evidence: Readonly<Record<string, EvidenceId>>;
}

/** Source-backed naming authority for one immutable structural candidate. */
export class SirSemanticNaming {
  private readonly records = new Map<string, SirRecord>();
  private readonly evidence = new Map<string, EvidenceId>();
  private readonly names = new Map<EvidenceId, string>();
  private readonly boundaries: SirSemanticBoundaries;

  constructor(private readonly structural: Snapshot) {
    const records = [...structural.records].sort((a, b) => a.id.localeCompare(b.id));
    for (const record of records) {
      if (record.kind !== 'SourceSpan') continue;
      const handle = `e${this.evidence.size}`;
      this.evidence.set(handle, record.id);
      this.names.set(record.id, handle);
    }
    for (const record of records) {
      if (record.evidenceIds.length === 0 || record.kind === 'SourceSpan') continue;
      this.records.set(`s${this.records.size}`, record);
    }
    this.boundaries = new SirSemanticBoundaries(structural, this.records);
  }

  /** Issues one repository-wide task over evidence-backed record identities. */
  task(): FactTaskGrant | undefined {
    if (this.records.size === 0 || this.evidence.size === 0 || nameRule === undefined)
      return undefined;
    return {
      taskId: 'describeSoftware',
      subjects: [...this.records.keys()],
      evidence: [...this.evidence.keys()],
      contexts: [],
      slots: this.boundaries.grants(),
      facets: [],
      associations: ['ExposesOperation'],
      references: [],
      vocabulary: [],
      literals: [{ iri: nameRule.predicate, type: 'string' }],
    };
  }

  /** Documents the only identity and citation pairs this task may use together. */
  handles(): SemanticNamingHandles {
    return {
      records: [...this.records].map(([handle, record]) => ({
        handle,
        recordId: record.id,
        evidenceHandles: record.evidenceIds.flatMap((id) => {
          const handle = this.names.get(id);
          if (handle === undefined)
            throw new SirIntegrityError(record.id, 'Canonical naming evidence is unbound');
          return [handle];
        }),
      })),
      evidence: Object.fromEntries(this.evidence),
    };
  }

  /** Reconciles supported descriptions while retaining structural assertions and their provenance. */
  assemble(
    run: AnalysisRun,
    batch: FactProposalBatch | undefined,
    ontology: Snapshot['ontology'] = this.structural.ontology,
    limitation?: AnalysisLimitation & { readonly identityDigest: string },
  ): SirDraft {
    const rule = nameRule;
    const requested = this.task();
    if (batch !== undefined && (requested?.taskId !== batch.taskId || rule === undefined))
      throw new SirIntegrityError(this.structural.snapshotId, 'Unexpected semantic naming task');
    const allocations = new Map<string, ReturnType<SirSemanticBoundaries['allocate']>>();
    const allocationEvidence = new Map<RecordId, Set<EvidenceId>>();
    const associations = new Map<Association['id'], Association>();
    const witnesses = new Map<Association['id'], AssociationProvenance>();
    let rejected = false;
    let withheld = false;
    const accept = (check: () => void) => {
      try {
        check();
      } catch (error) {
        if (!(error instanceof SemanticProposalRejection)) throw error;
        rejected = true;
      }
    };
    const add = (association: Association, evidenceIds: readonly EvidenceId[]) => {
      const previous = witnesses.get(association.id)?.supports[0]?.evidenceIds ?? [];
      associations.set(association.id, association);
      witnesses.set(association.id, {
        associationId: association.id,
        supports: [
          {
            runId: run.id,
            basis: 'inferred',
            evidenceIds: [...new Set([...previous, ...evidenceIds])].sort(),
          },
        ],
      });
    };
    for (const proposal of batch?.proposals ?? []) {
      if (proposal.kind !== 'proposeRecord') continue;
      accept(() => {
        const value = this.boundaries.allocate(
          proposal,
          proposal.evidenceHandles.map((id) => this.evidence.get(id)),
        );
        const previous = allocationEvidence.get(value.record.id) ?? new Set<EvidenceId>();
        for (const id of value.record.evidenceIds) previous.add(id);
        allocationEvidence.set(value.record.id, previous);
        allocations.set(proposal.handle, value);
        add(this.boundaries.implementation(value), value.record.evidenceIds);
      });
    }
    const newRecords: SirRecord[] = [...allocations.values()].map(({ record }) => ({
      ...record,
      evidenceIds: [...(allocationEvidence.get(record.id) ?? [])].sort(),
    }));
    const facts: FactProvenance[] = [];
    for (const proposal of batch?.proposals ?? []) {
      if (proposal.kind === 'proposeRecord') continue;
      accept(() => {
        const evidence = proposal.evidenceHandles.map((handle) => this.evidence.get(handle));
        if (proposal.kind === 'assertAssociation') {
          const supported = this.boundaries.exposure(proposal, allocations, evidence);
          add(supported.association, supported.evidence);
          return;
        }
        if (proposal.kind !== 'withhold' && proposal.kind !== 'assertLiteral')
          throw new SemanticProposalRejection('Unsupported naming operation');
        const record = this.records.get(proposal.subjectHandle);
        const allocated = allocations.get(proposal.subjectHandle)?.record;
        const id = record?.id ?? allocated?.id;
        const allocatedEvidence = id === undefined ? undefined : allocationEvidence.get(id);
        const verified = evidence.filter(
          (evidenceId): evidenceId is EvidenceId =>
            evidenceId !== undefined &&
            (record?.evidenceIds.includes(evidenceId) ??
              allocatedEvidence?.has(evidenceId) ??
              false),
        );
        if (
          id === undefined ||
          verified.length === 0 ||
          verified.length !== evidence.length ||
          proposal.contextHandle !== null
        )
          throw new SemanticProposalRejection('Semantic evidence does not establish this subject');
        if (proposal.kind === 'withhold') {
          withheld = true;
          return;
        }
        if (
          proposal.predicateIri !== rule?.predicate ||
          typeof proposal.value !== 'string' ||
          !proposal.value.trim()
        )
          throw new SemanticProposalRejection('Invalid semantic description');
        facts.push({
          subjectId: id,
          predicateIri: this.namePredicate(rule.predicate),
          object: { kind: 'literal', datatype, value: proposal.value },
          supports: [{ runId: run.id, basis: 'inferred', evidenceIds: verified }],
        });
      });
    }
    const reconciliation = new SirFactReconciliation(
      new Set(rule ? [rule.predicate] : []),
    ).reconcile(this.structural.provenance.facts, facts);
    const limitations = limitation === undefined ? [] : [limitation];
    if (rejected || withheld || reconciliation.withheld.length > 0) {
      limitations.push({
        code: 'semantic-facts-withheld',
        detail: 'Semantic reconciliation withheld unverified or conflicting proposals.',
        identityDigest: run.inputSha256,
      });
    }
    const gaps = limitations.flatMap((entry) => {
      const gap = this.semanticGap(entry);
      return gap === undefined ? [] : [gap];
    });
    newRecords.push(...gaps);
    const recordEvidence = new Map<string, readonly EvidenceId[]>(
      newRecords.map(({ id, evidenceIds }) => [id, evidenceIds]),
    );
    const reconciled = [...reconciliation.facts];
    for (const { subject, predicate, object } of SirRdfStatements.assertedBy({
      ...this.structural,
      records: newRecords,
      associations: [],
    })) {
      if (!this.isRegistered(predicate))
        throw new SirIntegrityError(subject, 'Unregistered semantic fact predicate');
      reconciled.push({
        subjectId: CanonicalIdentity.decodeRecordId(subject),
        predicateIri: predicate,
        object,
        supports: [
          { runId: run.id, basis: 'inferred', evidenceIds: recordEvidence.get(subject) ?? [] },
        ],
      });
    }
    const names = new Map(
      reconciled.flatMap(({ subjectId, predicateIri, object }) =>
        predicateIri === rule?.predicate &&
        object.kind === 'literal' &&
        typeof object.value === 'string'
          ? [[subjectId, object.value] as const]
          : [],
      ),
    );
    const records = [...this.structural.records, ...newRecords].map((record) => {
      const descriptiveName = names.get(record.id);
      return record.descriptiveName === undefined && descriptiveName !== undefined
        ? { ...record, descriptiveName }
        : record;
    });
    const { snapshotId: previous, ...base } = this.structural;
    const body = {
      ...base,
      ontology,
      records,
      associations: [...base.associations, ...associations.values()],
      coverage: this.structural.coverage.some(
        (item) => item.subjectId === base.sourceRevisionId && item.analysis === 'semantics',
      )
        ? base.coverage
        : [
            ...base.coverage,
            {
              subjectId: base.sourceRevisionId,
              analysis: 'semantics' as const,
              status: 'not-assessed' as const,
              gapIds: gaps.map(({ id }) => id),
            },
          ],
      provenance: {
        ...base.provenance,
        runs: [...base.provenance.runs, run],
        facts: reconciled,
        associations: [...base.provenance.associations, ...witnesses.values()],
      },
    };
    if (previous !== CanonicalIdentity.snapshotId(base))
      throw new SirIntegrityError(previous, 'Structural candidate changed before reconciliation');
    return SirDraft.reconstruct({ ...body, snapshotId: CanonicalIdentity.snapshotId(body) });
  }

  private semanticGap(
    limitation: AnalysisLimitation & { readonly identityDigest: string },
  ): Extract<SirRecord, { kind: 'AnalysisGap' }> | undefined {
    const primary = this.structural.records.find(
      (record) => record.id === this.structural.sourceRevisionId,
    );
    if (primary?.kind !== 'SourceRevision')
      throw new SirIntegrityError(
        this.structural.snapshotId,
        'Semantic limitation has no primary source revision',
      );
    const witness = this.structural.records
      .filter((record) => record.kind === 'SourceSpan')
      .filter((record) => record.revisionId === primary.id)
      .toSorted(
        (a, b) =>
          a.path.localeCompare(b.path) ||
          a.startByte - b.startByte ||
          b.endByteExclusive - a.endByteExclusive,
      )[0];
    if (witness === undefined) return undefined;
    const identity = {
      policy: 'contextual-finding' as const,
      key: CanonicalIdentity.tuple([
        primary.id,
        limitation.code,
        CanonicalIdentity.decodeSha256(limitation.identityDigest),
      ]),
    };
    return {
      kind: 'AnalysisGap',
      id: CanonicalIdentity.recordId<'AnalysisGap'>(
        { repository: primary.repositoryIdentifier, revision: primary.revisionIdentifier },
        identity,
      ),
      identity,
      evidenceIds: [witness.id],
      subjectId: primary.id,
      reason: limitation.detail,
    };
  }

  private isRegistered(value: string): value is FactProvenance['predicateIri'] {
    return predicates.has(value);
  }

  private namePredicate(value: string): FactProvenance['predicateIri'] {
    if (
      value !== nameRule?.predicate ||
      nameRule.datatype !== datatype ||
      !this.isRegistered(value)
    )
      throw new SirIntegrityError(
        this.structural.snapshotId,
        'Missing canonical description predicate',
      );
    return value;
  }
}
