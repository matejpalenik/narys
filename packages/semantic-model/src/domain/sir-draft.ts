import type {
  Association,
  RecordId,
  Record_SourceRevision,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity, type SourceOrigin } from './canonical-identity';
import {
  SirAssembly,
  type AssemblyResult,
  type AssemblySnapshot,
  type SirAssemblyCache,
} from './sir-assembly';
import { SirControlFlow } from './sir-control-flow';
import { SirGraphIntegrity } from './sir-graph-integrity';
import { SirIntegrityError } from './sir-integrity-error';
import { SirProvenance, type StructuralProof } from './sir-provenance';
import type { AssertionPlan } from './sir-rdf-statements';
import { EvidenceRevisions, PinnedEvidence, type PinnedSourceReader } from './source-evidence';

export { SirAssemblyCache } from './sir-assembly';

type IntegrityWork = { readonly reusedTerms: number; readonly reusedSubjects: number };

/** Holds indexed records while constructing a candidate for canonical snapshot admission. */
export class SirDraft {
  // Receipts cannot be attached to a caller-supplied payload. A weak key cannot
  // keep a previous revision alive when the worker evicts its generation.
  static readonly #terms = new WeakMap<AssertionPlan, string>();
  static readonly #structural = new WeakMap<Snapshot, StructuralProof>();
  #work: IntegrityWork = { reusedTerms: 0, reusedSubjects: 0 };
  public get integrity(): IntegrityWork {
    return this.#work;
  }

  /** Admit only finalized instances, including across asynchronous validation gates. */
  public static checked(value: SirDraft): boolean {
    return #assembly in value && value.#assembly !== undefined && Object.isFrozen(value);
  }

  /** Only the original frozen producer output can bypass the redundant rehash. */
  public static structuralBody(snapshot: Snapshot): Omit<Snapshot, 'snapshotId'> {
    const { snapshotId, ...body } = snapshot;
    if (!this.#structural.has(snapshot) && snapshotId !== CanonicalIdentity.snapshotId(body))
      throw new SirIntegrityError(snapshotId, 'Structural candidate changed before binding');
    return body;
  }

  readonly #records: Map<RecordId, SirRecord> = new Map();
  readonly #associations: Map<Association['id'], Association> = new Map();
  readonly #primary: SourceOrigin;
  readonly #snapshot: Snapshot;

  #assembly: AssemblyResult | undefined;
  public get assembly(): AssemblyResult {
    if (!this.#assembly)
      throw new SirIntegrityError(this.#snapshot.sourceRevisionId, 'Unfinished assembly');
    return this.#assembly;
  }

  private constructor(snapshot: Snapshot) {
    this.#snapshot = snapshot;
    const revision = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision) {
      throw new SirIntegrityError(
        snapshot.sourceRevisionId,
        'The primary source revision is missing',
      );
    }
    this.#primary = SirDraft.#origin(revision);
  }

  /** Reconstructs a draft from schema-checked data and verifies its identity and content digest. */
  public static reconstruct(snapshot: Snapshot): SirDraft {
    return this.#check(CanonicalIdentity.freeze(structuredClone(snapshot)), true);
  }

  /** Generate the mandatory deterministic facts from the same immutable input as the native root. */
  public static deterministic(
    body: Omit<Snapshot, 'snapshotId' | 'provenance'> & {
      provenance: Omit<Snapshot['provenance'], 'facts'>;
    },
    cache?: SirAssemblyCache,
  ): SirDraft {
    const run = body.provenance.runs[0];
    if (
      !run ||
      body.provenance.runs.length !== 1 ||
      'facts' in body.provenance ||
      'snapshotId' in body
    )
      throw new SirIntegrityError(
        body.sourceRevisionId,
        'Expected a single structural producer without supplied facts',
      );
    const fields = CanonicalIdentity.freeze({ ...body });
    const assembly = new SirAssembly(fields, cache);
    const facts = SirProvenance.deterministic(fields, run.id, assembly.plans);
    const provenance = Object.freeze({
      runs: fields.provenance.runs,
      facts: CanonicalIdentity.freeze(facts),
      associations: fields.provenance.associations,
    });
    const candidate = { ...fields, provenance };
    const snapshot = Object.freeze({
      ...candidate,
      snapshotId: CanonicalIdentity.snapshotId(candidate),
    });
    const offsets = new WeakMap<SirRecord, number>();
    const draft = this.#check(snapshot, false, assembly, offsets);
    this.#structural.set(snapshot, { snapshot, offsets });
    return draft;
  }

  /** Takes ownership of freshly produced JSON and derives the identity once, after freezing the input. */
  public static assemble(body: Omit<Snapshot, 'snapshotId'>, base?: Snapshot): SirDraft {
    if ('snapshotId' in body) {
      throw new SirIntegrityError(
        body.sourceRevisionId,
        'A draft cannot supply a snapshot identity',
      );
    }
    const fields = CanonicalIdentity.freeze({ ...body });
    const snapshot = Object.freeze({ ...fields, snapshotId: CanonicalIdentity.snapshotId(fields) });
    const proof =
      base &&
      base.sourceRevisionId === snapshot.sourceRevisionId &&
      this.#policy(base) === this.#policy(snapshot)
        ? this.#structural.get(base)
        : undefined;
    return this.#check(
      snapshot,
      false,
      base && new SirAssembly(snapshot, undefined, base),
      undefined,
      proof,
    );
  }

  static #policy(snapshot: Snapshot): string {
    return CanonicalIdentity.serialize(
      ['structural-terms-v1', snapshot.schemaVersion, snapshot.analysisMode, snapshot.ontology],
      'preserve',
    );
  }

  static #check(
    copy: Snapshot,
    verifyDigest: boolean,
    prepared?: SirAssembly,
    offsets?: WeakMap<SirRecord, number>,
    base?: StructuralProof,
  ): SirDraft {
    const draft = new SirDraft(copy);
    for (const record of copy.records) draft.#establishRecord(record);
    for (const association of copy.associations) draft.#establishAssociation(association);
    draft.#verifyRevisionRecords();
    new SirControlFlow(draft.#records).verify();
    const graph = new SirGraphIntegrity(draft.#records);
    const verifier = new SirProvenance(draft.#records, draft.#associations);
    const policy = this.#policy(copy);
    let reusedTerms = 0;
    const checkedPlan = (record: SirRecord) => {
      const plan = prepared?.plans.get(record);
      if (!plan || this.#terms.get(plan) !== policy) return undefined;
      for (const field of plan) if ('object' in field) reusedTerms++;
      return plan;
    };
    if (!offsets) graph.verify(copy);
    const facts = offsets
      ? verifier.verifyGenerated(copy, graph, checkedPlan, offsets)
      : verifier.verify(copy, base);
    const { snapshotId, ...body } = copy;
    if (verifyDigest && snapshotId !== CanonicalIdentity.snapshotId(body)) {
      throw new SirIntegrityError(snapshotId, 'The snapshot content digest does not match');
    }
    draft.#assembly = (prepared ?? new SirAssembly(copy)).finish(copy, facts).result;
    if (offsets && prepared)
      for (const plan of prepared.plans.values()) this.#terms.set(plan, policy);
    draft.#work = Object.freeze({ reusedTerms, reusedSubjects: verifier.reusedSubjects });
    Object.freeze(draft);
    return draft;
  }

  /** Build a detached, replayable copy on demand. Ordinary reads retain only the result and counters. */
  public compact(): AssemblySnapshot {
    const facts = new SirProvenance(this.#records, this.#associations).verify(this.#snapshot);
    const exportable = new SirAssembly(this.#snapshot).finish(this.#snapshot, facts);
    if (exportable.result.id !== this.assembly.id)
      throw new SirIntegrityError(this.#snapshot.snapshotId, 'Inconsistent assembly root');
    return exportable;
  }

  /** Returns the frozen canonical candidate for the remaining admission gates. */
  public candidate(): Snapshot {
    return this.#snapshot;
  }

  /** Verifies every source span under the immutable origins supplied by trusted acquisition. */
  public verifyEvidence(
    source: PinnedSourceReader,
    authorizedPrimary: SourceOrigin,
    dependencies: readonly SourceOrigin[],
  ): number {
    if (SirDraft.#originKey(this.#primary) !== SirDraft.#originKey(authorizedPrimary)) {
      throw new SirIntegrityError(
        this.#snapshot.sourceRevisionId,
        'The primary revision was not acquired',
      );
    }
    const trusted = EvidenceRevisions.create(authorizedPrimary, dependencies);
    const evidence = new PinnedEvidence(trusted, source);
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.SourceRevision) trusted.authorize(SirDraft.#origin(record));
    }
    let verified = 0;
    for (const record of this.#records.values()) {
      if (record.kind !== RecordKinds.SourceSpan) continue;
      evidence.verify(this.#sourceOrigin(record.revisionId), record);
      verified++;
    }
    return verified;
  }

  #establishRecord(record: SirRecord): void {
    if (this.#records.has(record.id)) {
      throw new SirIntegrityError(record.id, 'Duplicate canonical record identity');
    }
    if (CanonicalIdentity.recordId(this.#primary, record.identity) !== record.id) {
      throw new SirIntegrityError(record.id, 'Record identity does not match the primary revision');
    }
    this.#records.set(record.id, record);
  }

  #establishAssociation(association: Association): void {
    if (!this.#records.has(association.sourceId) || !this.#records.has(association.targetId)) {
      throw new SirIntegrityError(association.id, 'An association endpoint is absent');
    }
    const canonicalId = CanonicalIdentity.associationId(
      association.kind,
      association.sourceId,
      association.targetId,
    );
    if (canonicalId !== association.id || this.#associations.has(canonicalId)) {
      throw new SirIntegrityError(association.id, 'Invalid or duplicate association identity');
    }
    this.#associations.set(canonicalId, association);
  }

  #verifyRevisionRecords(): void {
    const origins = new Set<string>();
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.SourceRevision) {
        const key = SirDraft.#originKey(SirDraft.#origin(record));
        if (
          origins.has(key) ||
          (record.identity.policy !== 'fixture' &&
            (record.identity.policy !== 'revision' || record.identity.key !== key))
        ) {
          throw new SirIntegrityError(record.id, 'Invalid or duplicate immutable source origin');
        }
        origins.add(key);
      }
      if (record.kind === RecordKinds.SourceSpan) {
        const origin = this.#sourceOrigin(record.revisionId);
        const key = CanonicalIdentity.spanKey(origin, record);
        if (
          record.identity.policy !== 'fixture' &&
          (record.identity.policy !== key.policy || record.identity.key !== key.key)
        ) {
          throw new SirIntegrityError(
            record.id,
            'Source span identity does not match its origin and interval',
          );
        }
        const granularity = record.startColumn === undefined ? 'line' : 'column';
        if (record.granularity !== granularity) {
          throw new SirIntegrityError(
            record.id,
            'Source span granularity does not match its coordinates',
          );
        }
      }
    }
  }

  #sourceOrigin(id: RecordId<typeof RecordKinds.SourceRevision>): SourceOrigin {
    const revision = this.#records.get(id);
    if (revision?.kind !== RecordKinds.SourceRevision) {
      throw new SirIntegrityError(id, 'Source evidence does not identify a source revision');
    }
    return SirDraft.#origin(revision);
  }

  static #origin(revision: Record_SourceRevision): SourceOrigin {
    return { repository: revision.repositoryIdentifier, revision: revision.revisionIdentifier };
  }

  static #originKey(origin: SourceOrigin): string {
    return CanonicalIdentity.revisionKey(origin).key;
  }
}
