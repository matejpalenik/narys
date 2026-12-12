import type { RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import type { SourceOrigin } from './canonical-identity';
import type { SirDraft } from './sir-draft';
import { SirIntegrityError } from './sir-integrity-error';
import { type SirRdfStatement, SirRdfStatements } from './sir-rdf-statements';
import type { PinnedSourceReader } from './source-evidence';

/** Historical sealed snapshots keep their original release pins and identity. */
export type ReadableSirSnapshot =
  | Snapshot
  | (Omit<Snapshot, 'schemaVersion' | 'ontology'> & {
      readonly schemaVersion: '0.1.0-draft.3';
      readonly ontology: {
        readonly [Pin in keyof Snapshot['ontology']]: Pin extends 'modules'
          ? Snapshot['ontology'][Pin]
          : string;
      };
    });

/** Immutable origins and already acquired source bytes within this workspace's authorization. */
export interface AcquiredSirSource {
  readonly primary: SourceOrigin;
  readonly dependencies: readonly SourceOrigin[];
  readonly source: PinnedSourceReader;
}

/** Executes mandatory ontology conformance against the approved federation. */
export interface SirOntologyAdmission {
  /** Rejects if any applicable SHACL or integrity check fails or cannot run. */
  verify(ontology: Snapshot['ontology'], asserted: readonly SirRdfStatement[]): Promise<void>;
}

/** Verifies identity anchors and semantic producer authority against trusted analysis results. */
export interface SirSourceAuthority {
  /** Rejects unsupported identities, classifications, assertions and coverage. */
  verify(candidate: Snapshot): Promise<void>;
}

const admitted = Symbol('admitted SIR');

/** An immutable snapshot whose production admission gates have passed. */
export class SirSnapshot {
  readonly #value: Snapshot;
  readonly #records: ReadonlyMap<RecordId, SirRecord>;

  private constructor(candidate: Snapshot, grant: typeof admitted) {
    if (grant !== admitted)
      throw new SirIntegrityError(candidate.snapshotId, 'SIR admission required');
    this.#value = candidate;
    this.#records = new Map(candidate.records.map((record) => [record.id, record]));
    Object.freeze(this);
  }

  /** Completes mandatory gates over one frozen candidate and constructs a publishable snapshot. */
  public static async admit(
    draft: SirDraft,
    source: AcquiredSirSource,
    ontology: SirOntologyAdmission,
    authority: SirSourceAuthority,
  ): Promise<SirSnapshot> {
    const candidate = draft.candidate();
    if (candidate.records.some((record) => record.identity.policy === 'fixture')) {
      throw new SirIntegrityError(
        candidate.snapshotId,
        'Fixture identities are forbidden in production admission',
      );
    }
    const provenance = [...candidate.provenance.facts, ...candidate.provenance.associations];
    if (provenance.some((fact) => fact.supports.some((support) => support.basis === 'fixture'))) {
      throw new SirIntegrityError(
        candidate.snapshotId,
        'Fixture provenance is forbidden in production admission',
      );
    }
    draft.verifyEvidence(source.source, source.primary, source.dependencies);
    await ontology.verify(candidate.ontology, SirRdfStatements.assertedBy(candidate));
    await authority.verify(candidate);
    return new SirSnapshot(candidate, admitted);
  }

  /** Verifies an authored fixture without granting a production admission receipt. */
  public static async verifyFixture(
    draft: SirDraft,
    source: AcquiredSirSource,
    ontology: SirOntologyAdmission,
  ): Promise<Snapshot> {
    const candidate = draft.candidate();
    if (!candidate.records.every((record) => record.identity.policy === 'fixture')) {
      throw new SirIntegrityError(
        candidate.snapshotId,
        'Fixture verification requires fixture identities',
      );
    }
    draft.verifyEvidence(source.source, source.primary, source.dependencies);
    await ontology.verify(candidate.ontology, SirRdfStatements.assertedBy(candidate));
    return candidate;
  }

  /** Returns the admitted, frozen serialization for persistence and digest verification. */
  public serialize(): Snapshot {
    return this.#value;
  }

  /** Retrieves canonical knowledge by its admitted identity. */
  public record(id: RecordId): SirRecord | undefined {
    return this.#records.get(id);
  }
}
