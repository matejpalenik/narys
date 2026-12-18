import type { RecordId, SirRecord, Snapshot, SnapshotId } from '@narys/semantic-model';
import { CanonicalIdentity, type AssemblyId, type SourceOrigin } from './canonical-identity';
import { SirDraft } from './sir-draft';
import { AssemblySnapshot } from './sir-assembly';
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
  /** A streaming adapter derives assertions from these exact, already checked members. */
  verifyGraph?(graph: Pick<Snapshot, 'ontology' | 'records' | 'associations'>): Promise<void>;
  /** Rejects if any applicable SHACL or integrity check fails or cannot run. */
  verify(ontology: Snapshot['ontology'], asserted: readonly SirRdfStatement[]): Promise<void>;
}

/** Verifies identity anchors and semantic producer authority against trusted analysis results. */
export interface SirSourceAuthority {
  /** Rejects unsupported identities, classifications, assertions and coverage. */
  verify(candidate: Snapshot): Promise<void>;
}

/** Trusted worker services. A derivation must independently establish both identities. */
export interface NativeAdmission {
  validate(candidate: Snapshot): void | Promise<void>;
  reproduce(): { readonly id: AssemblyId; readonly snapshotId: SnapshotId };
}

const admitted = Symbol('admitted SIR');

/** An immutable snapshot whose production admission gates have passed. */
export class SirSnapshot {
  readonly #value: Snapshot;
  readonly #records: ReadonlyMap<RecordId, SirRecord>;

  /** Only the native gate grants the versioned identity. Persistence still uses serialize(). */
  public readonly nativeId: AssemblyId | undefined;

  private constructor(candidate: Snapshot, grant: typeof admitted, nativeId?: AssemblyId) {
    if (grant !== admitted)
      throw new SirIntegrityError(candidate.snapshotId, 'SIR admission required');
    this.#value = candidate;
    this.nativeId = nativeId;
    this.#records = new Map(candidate.records.map((record) => [record.id, record]));
    Object.freeze(this);
  }

  /** A structural lookalike or a serialized object is never a grant. */
  public static isAdmitted(value: SirSnapshot): boolean {
    return #value in value && Object.isFrozen(value);
  }

  /** Bind the admission grant to a pinned v1 root, including on compact replay.
   * Rebuild the root from the members instead of trusting archive metadata. */
  public static async admitNative(
    input: SirDraft | AssemblySnapshot,
    expected: AssemblyId,
    source: AcquiredSirSource,
    ontology: SirOntologyAdmission,
    authority: NativeAdmission,
  ): Promise<SirSnapshot> {
    const id = CanonicalIdentity.decodeAssemblyId(expected);
    const draft = input instanceof AssemblySnapshot ? SirDraft.assemble(input.expand()) : input;
    if (
      !SirDraft.checked(draft) ||
      draft.assembly.id !== id ||
      (input instanceof AssemblySnapshot && input.result.id !== id)
    )
      throw new SirIntegrityError(id, 'Native root differs from the pinned candidate');
    const candidate = draft.candidate();
    await authority.validate(candidate);
    await this.#verify(draft, source, ontology);
    const reproduced = authority.reproduce();
    if (reproduced.id !== id || reproduced.snapshotId !== candidate.snapshotId)
      throw new SirIntegrityError(id, 'Candidate differs from the authorized derivation');
    return new SirSnapshot(candidate, admitted, id);
  }

  /** Completes mandatory gates over one frozen candidate and constructs a publishable snapshot. */
  public static async admit(
    draft: SirDraft,
    source: AcquiredSirSource,
    ontology: SirOntologyAdmission,
    authority: SirSourceAuthority,
  ): Promise<SirSnapshot> {
    if (!SirDraft.checked(draft)) throw new TypeError('Expected a checked SIR draft');
    const candidate = draft.candidate();
    await this.#verify(draft, source, ontology);
    await authority.verify(candidate);
    return new SirSnapshot(candidate, admitted);
  }

  static async #verify(
    draft: SirDraft,
    source: AcquiredSirSource,
    ontology: SirOntologyAdmission,
  ): Promise<void> {
    const candidate = draft.candidate();
    if (candidate.records.some((record) => record.identity.policy === 'fixture')) {
      throw new SirIntegrityError(
        candidate.snapshotId,
        'Fixture identities are forbidden in production admission',
      );
    }
    if (
      [candidate.provenance.facts, candidate.provenance.associations].some((group) =>
        group.some((fact) => fact.supports.some((support) => support.basis === 'fixture')),
      )
    ) {
      throw new SirIntegrityError(
        candidate.snapshotId,
        'Fixture provenance is forbidden in production admission',
      );
    }
    draft.verifyEvidence(source.source, source.primary, source.dependencies);
    if (ontology.verifyGraph) {
      await ontology.verifyGraph({
        ontology: candidate.ontology,
        records: candidate.records,
        associations: candidate.associations,
      });
      return;
    }
    const asserted: SirRdfStatement[] = [];
    for (const { statements } of SirRdfStatements.bySubject(candidate)) {
      for (const statement of statements) asserted.push(statement);
    }
    await ontology.verify(candidate.ontology, asserted);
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
