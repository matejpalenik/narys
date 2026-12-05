import type {
  Association,
  AssertionSupport,
  RecordId,
  SirRecord,
  Snapshot,
} from '../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity } from './canonical-identity';
import { SirIntegrityError } from './sir-integrity-error';
import { SirRdfStatements } from './sir-rdf-statements';

/** Enforces one canonical assertion per fact and independently qualified supporting evidence. */
export class SirProvenance {
  constructor(
    private readonly records: ReadonlyMap<RecordId, SirRecord>,
    private readonly associations: ReadonlyMap<Association['id'], Association>,
  ) {}

  /** Checks assertion closure, association witnesses, and support against canonical knowledge. */
  verify(snapshot: Snapshot): void {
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
    const closure = new Set(
      SirRdfStatements.closure(asserted).map((fact) => SirRdfStatements.key(fact)),
    );
    const associationFacts = new Set(
      snapshot.associations.map((association) =>
        SirRdfStatements.key(SirRdfStatements.association(association)),
      ),
    );
    const supportedFacts = new Set<string>();
    for (const fact of snapshot.provenance.facts) {
      const { subjectId, predicateIri, object } = fact;
      const key = SirRdfStatements.key({ subject: subjectId, predicate: predicateIri, object });
      if (!closure.has(key) || associationFacts.has(key) || supportedFacts.has(key)) {
        throw new SirIntegrityError(
          subjectId,
          'Provenance does not identify a unique established fact',
        );
      }
      supportedFacts.add(key);
      this.verifySupports(subjectId, fact.supports, runs, contexts);
    }
    for (const fact of asserted) {
      const key = SirRdfStatements.key(fact);
      if (!associationFacts.has(key) && !supportedFacts.has(key)) {
        throw new SirIntegrityError(fact.subject, 'Canonical assertion is missing provenance');
      }
    }
    const supportedAssociations = new Set<Association['id']>();
    for (const witness of snapshot.provenance.associations) {
      const { associationId } = witness;
      if (!this.associations.has(associationId) || supportedAssociations.has(associationId)) {
        throw new SirIntegrityError(
          associationId,
          'Provenance does not identify a unique association',
        );
      }
      supportedAssociations.add(associationId);
      this.verifySupports(associationId, witness.supports, runs, contexts);
    }
    for (const id of this.associations.keys()) {
      if (!supportedAssociations.has(id))
        throw new SirIntegrityError(id, 'Association is missing provenance');
    }
  }

  private verifySupports(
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
        if (this.records.get(evidenceId)?.kind !== 'SourceSpan') {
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
