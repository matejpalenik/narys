import type {
  Association,
  AssertionSupport,
  RecordId,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';
import { SirIntegrityError } from './sir-integrity-error';
import { SirRdfStatements } from './sir-rdf-statements';

/** Enforces one canonical assertion per fact and independently qualified supporting evidence. */
export class SirProvenance {
  readonly #records: ReadonlyMap<RecordId, SirRecord>;
  readonly #associations: ReadonlyMap<Association['id'], Association>;

  public constructor(
    records: ReadonlyMap<RecordId, SirRecord>,
    associations: ReadonlyMap<Association['id'], Association>,
  ) {
    this.#records = records;
    this.#associations = associations;
  }

  /** Checks assertion closure, association witnesses, and support against canonical knowledge. */
  public verify(snapshot: Snapshot): void {
    const runs = new Set(snapshot.provenance.runs.map((run) => run.id));
    const contexts = new Set(snapshot.contexts.map((context) => context.id));
    if (
      runs.size !== snapshot.provenance.runs.length ||
      contexts.size !== snapshot.contexts.length
    ) {
      throw new SirIntegrityError(
        snapshot.snapshotId,
        'Duplicate provenance run or analysis context',
      );
    }
    const asserted = SirRdfStatements.assertedBy(snapshot);
    const associationFacts = new Set(
      snapshot.associations.map((association) =>
        SirRdfStatements.key(SirRdfStatements.association(association)),
      ),
    );
    const required = new Map<string, string | null>();
    for (const statement of asserted) {
      const key = SirRdfStatements.key(statement);
      if (!associationFacts.has(key)) required.set(key, statement.subject);
    }
    const supportedImplications = new Set<string>();
    let closure: ReadonlySet<string> | undefined;
    for (const fact of snapshot.provenance.facts) {
      const { subjectId, predicateIri, object } = fact;
      const key = SirRdfStatements.key({ subject: subjectId, predicate: predicateIri, object });
      const subject = required.get(key);
      if (associationFacts.has(key) || subject === null || supportedImplications.has(key)) {
        throw new SirIntegrityError(
          subjectId,
          'Provenance does not identify a unique established fact',
        );
      }
      if (subject === undefined) {
        // Most support cites explicit facts. Compute the full closure only for assertions
        // that need to demonstrate a registered implication.
        closure ??= new Set(SirRdfStatements.closure(asserted).map(SirRdfStatements.key));
        if (!closure.has(key))
          throw new SirIntegrityError(
            subjectId,
            'Provenance does not identify a unique established fact',
          );
        supportedImplications.add(key);
      } else {
        required.set(key, null);
      }
      this.#verifySupports(subjectId, fact.supports, runs, contexts);
    }
    for (const subject of required.values()) {
      if (subject !== null)
        throw new SirIntegrityError(subject, 'Canonical assertion is missing provenance');
    }
    const supportedAssociations = new Set<Association['id']>();
    for (const witness of snapshot.provenance.associations) {
      const { associationId } = witness;
      if (!this.#associations.has(associationId) || supportedAssociations.has(associationId)) {
        throw new SirIntegrityError(
          associationId,
          'Provenance does not identify a unique association',
        );
      }
      supportedAssociations.add(associationId);
      this.#verifySupports(associationId, witness.supports, runs, contexts);
    }
    for (const id of this.#associations.keys()) {
      if (!supportedAssociations.has(id))
        throw new SirIntegrityError(id, 'Association is missing provenance');
    }
  }

  #verifySupports(
    subject: string,
    supports: readonly AssertionSupport[],
    runs: ReadonlySet<string>,
    contexts: ReadonlySet<string>,
  ): void {
    if (supports.length === 0)
      throw new SirIntegrityError(subject, 'Assertion requires provenance support');
    const independent = new Set<string>();
    for (const support of supports) {
      const { runId, contextId, basis } = support;
      const key = CanonicalIdentity.tuple([runId, contextId ?? null, basis]);
      if (
        independent.has(key) ||
        !runs.has(runId) ||
        (contextId !== undefined && !contexts.has(contextId))
      ) {
        throw new SirIntegrityError(subject, 'Invalid or duplicate provenance support');
      }
      for (const evidenceId of support.evidenceIds) {
        if (this.#records.get(evidenceId)?.kind !== RecordKinds.SourceSpan) {
          throw new SirIntegrityError(
            subject,
            'Provenance support references missing source evidence',
          );
        }
      }
      independent.add(key);
    }
  }
}
