import type {
  Association,
  RecordId,
  Record_SourceRevision,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity, type SourceOrigin } from './canonical-identity';
import { SirControlFlow } from './sir-control-flow';
import { SirGraphIntegrity } from './sir-graph-integrity';
import { SirIntegrityError } from './sir-integrity-error';
import { SirProvenance } from './sir-provenance';
import { EvidenceRevisions, PinnedEvidence, type PinnedSourceReader } from './source-evidence';

/** Holds indexed records while constructing a candidate for canonical snapshot admission. */
export class SirDraft {
  readonly #records: Map<RecordId, SirRecord> = new Map();
  readonly #associations: Map<Association['id'], Association> = new Map();
  readonly #primary: SourceOrigin;
  readonly #snapshot: Snapshot;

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
    const copy = CanonicalIdentity.freeze(structuredClone(snapshot));
    const draft = new SirDraft(copy);
    for (const record of copy.records) draft.#establishRecord(record);
    for (const association of copy.associations) draft.#establishAssociation(association);
    draft.#verifyRevisionRecords();
    new SirControlFlow(draft.#records).verify();
    new SirGraphIntegrity(draft.#records).verify(copy);
    new SirProvenance(draft.#records, draft.#associations).verify(copy);
    const { snapshotId, ...body } = copy;
    if (snapshotId !== CanonicalIdentity.snapshotId(body)) {
      throw new SirIntegrityError(snapshotId, 'The snapshot content digest does not match');
    }
    return draft;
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
