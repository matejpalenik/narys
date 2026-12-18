import type {
  Association,
  AssertionSupport,
  FactProvenance,
  RecordId,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';
import { sirPredicates } from './generated/sir-pins';
import type { SirGraphIntegrity } from './sir-graph-integrity';
import { SirIntegrityError } from './sir-integrity-error';
import { SirRdfStatements, type AssertionPlan } from './sir-rdf-statements';

/** Only direct subjects of a checked single-producer draft have an offset. */
export interface StructuralProof {
  readonly snapshot: Snapshot;
  readonly offsets: WeakMap<SirRecord, number>;
}

type FactRecipe = { defaultRun: string | null; explicit: FactProvenance[] };

/** Enforces one canonical assertion per fact and independently qualified supporting evidence. */
export class SirProvenance {
  static readonly #registered: ReadonlySet<string> = new Set(sirPredicates);

  /** Expands only facts established by this record alone. Incoming assertions remain explicit. */
  public static localFacts(record: SirRecord, runId: string): FactProvenance[] {
    const supports = [
      {
        runId,
        basis: 'deterministic' as const,
        evidenceIds: record.evidenceIds,
        ...(record.contextId === undefined ? {} : { contextId: record.contextId }),
      },
    ];
    return SirRdfStatements.local(record).map(({ predicate, object }) => {
      if (!this.#isPredicate(predicate))
        throw new SirIntegrityError(record.id, 'Unregistered assertion predicate');
      return { subjectId: record.id, predicateIri: predicate, object, supports };
    });
  }

  /** Bind the cached literal terms and current references to one freshly established run. */
  public static deterministic(
    snapshot: Pick<Snapshot, 'records' | 'associations'>,
    runId: string,
    plans?: ReadonlyMap<SirRecord, AssertionPlan>,
    facts: FactProvenance[] = [],
    overrides?: ReadonlySet<string>,
  ): FactProvenance[] {
    for (const { record, statements, associations } of SirRdfStatements.bySubject(
      snapshot,
      plans,
    )) {
      const supports = [
        {
          runId,
          basis: 'deterministic' as const,
          evidenceIds: record.evidenceIds,
          ...(record.contextId === undefined ? {} : { contextId: record.contextId }),
        },
      ];
      for (const statement of statements) {
        if (associations.size || overrides?.size) {
          const key = SirRdfStatements.key(statement);
          if (associations.has(key) || overrides?.has(key)) continue;
        }
        const { predicate, object } = statement;
        if (!this.#isPredicate(predicate))
          throw new SirIntegrityError(record.id, 'Unregistered assertion predicate');
        facts.push({ subjectId: record.id, predicateIri: predicate, object, supports });
      }
    }
    return facts;
  }

  static #isPredicate(predicate: string): predicate is FactProvenance['predicateIri'] {
    return this.#registered.has(predicate);
  }

  readonly #records: ReadonlyMap<RecordId, SirRecord>;
  readonly #associations: ReadonlyMap<Association['id'], Association>;

  public constructor(
    records: ReadonlyMap<RecordId, SirRecord>,
    associations: ReadonlyMap<Association['id'], Association>,
  ) {
    this.#records = records;
    this.#associations = associations;
  }

  #roster(snapshot: Snapshot): { runs: Set<string>; contexts: Set<string> } {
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
    return { runs, contexts };
  }

  /** Only the internal deterministic writer emits one exact, ordered sequence. An
   * independent mapping checks cold terms. Every reference and support is current. */
  public verifyGenerated(
    snapshot: Snapshot,
    graph: SirGraphIntegrity,
    checkedPlan: (record: SirRecord) => AssertionPlan | undefined,
    offsets: WeakMap<SirRecord, number>,
  ): FactRecipe {
    const { runs, contexts } = this.#roster(snapshot);
    const { facts } = snapshot.provenance;
    const run = snapshot.provenance.runs[0];
    if (!run || runs.size !== 1)
      throw new SirIntegrityError(snapshot.snapshotId, 'Expected a single structural producer');
    let index = 0;
    graph.verify(snapshot, {
      get: checkedPlan,
      inspect: ({ record, statements, associations, localOnly }) => {
        if (localOnly) offsets.set(record, index);
        let verified: readonly AssertionSupport[] | undefined;
        for (const statement of statements) {
          if (associations.size && associations.has(SirRdfStatements.key(statement))) continue;
          const fact = facts[index++];
          const a = fact?.object,
            b = statement.object;
          if (
            !fact ||
            !a ||
            fact.subjectId !== record.id ||
            fact.predicateIri !== statement.predicate ||
            (a !== b &&
              (a.kind !== b.kind ||
                a.value !== b.value ||
                (a.kind === 'literal' && b.kind === 'literal' && a.datatype !== b.datatype) ||
                Object.keys(a).length !== Object.keys(b).length)) ||
            !SirProvenance.#isDefault(record, fact, run.id)
          )
            throw new SirIntegrityError(
              record.id,
              'Structural assertion differs from the canonical mapping',
            );
          if (verified !== fact.supports) {
            this.#verifySupports(record.id, fact.supports, runs, contexts);
            verified = fact.supports;
          }
        }
      },
    });
    if (index !== facts.length)
      throw new SirIntegrityError(snapshot.snapshotId, 'Unexpected structural assertions');
    this.#verifyAssociations(snapshot, runs, contexts);
    return { defaultRun: index === 0 ? null : run.id, explicit: [] };
  }

  #reusedSubjects = 0;
  public get reusedSubjects(): number {
    return this.#reusedSubjects;
  }

  /** Checks assertion closure, association witnesses, and support against canonical knowledge. */
  public verify(snapshot: Snapshot, base?: StructuralProof): FactRecipe {
    const { runs, contexts } = this.#roster(snapshot);
    // Registered implications preserve their subject. Check each local closure independently.
    const facts = new Map<string, Snapshot['provenance']['facts'][number][]>();
    // Pick the common deterministic run independently of fact order. Only an exact
    // match on a mandatory statement can be represented by the default recipe.
    const counts = new Map<string, number>();
    for (const fact of snapshot.provenance.facts) {
      const first = fact.supports[0];
      if (fact.supports.length === 1 && first?.basis === 'deterministic')
        counts.set(first.runId, (counts.get(first.runId) ?? 0) + 1);
      const group = facts.get(fact.subjectId) ?? [];
      group.push(fact);
      facts.set(fact.subjectId, group);
    }
    const defaultRun = [...counts.keys()]
      .sort()
      .reduce<string | null>(
        (best, id) =>
          (counts.get(id) ?? 0) > (best === null ? 0 : (counts.get(best) ?? 0)) ? id : best,
        null,
      );
    const explicit: FactProvenance[] = [];
    const producer = base?.snapshot.provenance.runs[0];
    const canReuse =
      base && producer && producer.id === defaultRun && snapshot.provenance.runs.includes(producer)
        ? (record: SirRecord) => {
            const start = base.offsets.get(record);
            const group = facts.get(record.id);
            if (start === undefined || !group?.length) return false;
            const original = base.snapshot.provenance.facts;
            // Prove both boundaries. A prefix, duplicate or reordered group must be rechecked.
            if (
              original[start + group.length]?.subjectId === record.id ||
              !group.every((fact, i) => fact === original[start + i])
            )
              return false;
            // The checked producer uses exactly this record's evidence and context on every fact.
            const first = group[0];
            if (!first) return false;
            this.#verifySupports(record.id, first.supports, runs, contexts);
            facts.delete(record.id);
            this.#reusedSubjects++;
            return true;
          }
        : undefined;
    for (const { record, statements, associations } of SirRdfStatements.bySubject(
      snapshot,
      undefined,
      canReuse,
    )) {
      const required = new Set(statements.map(SirRdfStatements.key));
      for (const key of associations) required.delete(key);
      const seen = new Set<string>();
      let closure: ReadonlySet<string> | undefined;
      for (const fact of facts.get(record.id) ?? []) {
        const { subjectId, predicateIri, object } = fact;
        const key = SirRdfStatements.key({ subject: subjectId, predicate: predicateIri, object });
        if (associations.has(key) || seen.has(key))
          throw new SirIntegrityError(
            subjectId,
            'Provenance does not identify a unique established fact',
          );
        seen.add(key);
        const mandatory = required.delete(key);
        if (!mandatory) {
          closure ??= new Set(SirRdfStatements.closure(statements).map(SirRdfStatements.key));
          if (!closure.has(key))
            throw new SirIntegrityError(
              subjectId,
              'Provenance does not identify a unique established fact',
            );
        }
        this.#verifySupports(subjectId, fact.supports, runs, contexts);
        if (!mandatory || !SirProvenance.#isDefault(record, fact, defaultRun)) explicit.push(fact);
      }
      if (required.size > 0)
        throw new SirIntegrityError(record.id, 'Canonical assertion is missing provenance');
      facts.delete(record.id);
    }
    for (const id of facts.keys())
      throw new SirIntegrityError(id, 'Provenance does not identify a unique established fact');
    this.#verifyAssociations(snapshot, runs, contexts);
    return { defaultRun, explicit };
  }

  #verifyAssociations(
    snapshot: Snapshot,
    runs: ReadonlySet<string>,
    contexts: ReadonlySet<string>,
  ): void {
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

  static #isDefault(record: SirRecord, fact: FactProvenance, run: string | null): boolean {
    const support = fact.supports[0];
    if (
      fact.supports.length !== 1 ||
      !support ||
      support.runId !== run ||
      support.basis !== 'deterministic' ||
      support.contextId !== record.contextId ||
      Object.keys(fact).length !== 4 ||
      Object.keys(support).length !== (record.contextId === undefined ? 3 : 4)
    )
      return false;
    const a = record.evidenceIds,
      b = support.evidenceIds;
    return (
      a === b ||
      (a.length === b.length &&
        (a.every((id, i) => b[i] === id) ||
          CanonicalIdentity.serialize(a) === CanonicalIdentity.serialize(b)))
    );
  }

  #verifySupports(
    subject: string,
    supports: readonly AssertionSupport[],
    runs: ReadonlySet<string>,
    contexts: ReadonlySet<string>,
  ): void {
    if (supports.length === 0)
      throw new SirIntegrityError(subject, 'Assertion requires provenance support');
    const independent = supports.length > 1 ? new Set<string>() : undefined;
    for (const support of supports) {
      const { runId, contextId, basis } = support;
      const key = independent ? CanonicalIdentity.tuple([runId, contextId ?? null, basis]) : '';
      if (
        independent?.has(key) ||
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
      independent?.add(key);
    }
  }
}
