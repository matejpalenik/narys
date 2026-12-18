import type { AssertionSupport, FactProvenance, RecordId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';

/** A disputed semantic value that did not become part of canonical knowledge. */
export interface WithheldFact {
  readonly subjectId: RecordId;
  readonly predicateIri: FactProvenance['predicateIri'];
  readonly reason: 'contradicts-established-fact' | 'conflicting-semantic-values';
}

/** Canonical assertions and explicit limitations after deterministic conflict resolution. */
export interface ReconciledFacts {
  readonly facts: readonly FactProvenance[];
  readonly withheld: readonly WithheldFact[];
}

/** Combines already authorized facts without overwriting established source knowledge. */
export class SirFactReconciliation {
  readonly #singleValued: ReadonlySet<string>;

  public constructor(singleValued: ReadonlySet<string>) {
    this.#singleValued = new Set(singleValued);
  }

  /** Reuses verified, unique structural facts outside the proposed and single-valued predicates. */
  public reconcileEstablished(
    established: readonly FactProvenance[],
    authorized: readonly FactProvenance[],
  ): ReconciledFacts {
    const touched = new Set(authorized.map((fact) => fact.subjectId));
    const unchanged: FactProvenance[] = [];
    const affected: FactProvenance[] = [];
    for (const fact of established) {
      if (touched.has(fact.subjectId) || this.#singleValued.has(fact.predicateIri))
        affected.push(fact);
      else unchanged.push(fact);
    }
    const result = this.reconcile(affected, authorized);
    for (const fact of result.facts) unchanged.push(fact);
    return { facts: unchanged, withheld: result.withheld };
  }

  /** Reuses an assertion when values agree, preserves independent support and withholds conflicts. */
  public reconcile(
    established: readonly FactProvenance[],
    authorized: readonly FactProvenance[],
  ): ReconciledFacts {
    const source = this.#group(established);
    const proposed = this.#group(authorized);
    const facts: FactProvenance[] = [];
    const withheld: WithheldFact[] = [];
    for (const key of [...new Set([...source.keys(), ...proposed.keys()])].sort()) {
      const current = source.get(key) ?? [];
      const pending = proposed.get(key) ?? [];
      const first = current[0] ?? pending[0];
      if (first === undefined) continue;
      const { subjectId, predicateIri } = first;
      const original = this.#byValue(current);
      const suggestions = this.#byValue(pending);
      if (this.#singleValued.has(predicateIri)) {
        if (original.size > 1)
          throw new SirIntegrityError(
            subjectId,
            'Established state violates a single-valued predicate',
          );
        if (original.size === 1 && [...suggestions.keys()].some((value) => !original.has(value))) {
          withheld.push({ subjectId, predicateIri, reason: 'contradicts-established-fact' });
          for (const value of suggestions.keys())
            if (!original.has(value)) suggestions.delete(value);
        } else if (original.size === 0 && suggestions.size > 1) {
          withheld.push({ subjectId, predicateIri, reason: 'conflicting-semantic-values' });
          continue;
        }
      }
      for (const value of [...new Set([...original.keys(), ...suggestions.keys()])].sort()) {
        const assertions = [...(original.get(value) ?? []), ...(suggestions.get(value) ?? [])];
        const established = assertions[0];
        if (established !== undefined)
          facts.push({
            ...established,
            supports: SirFactReconciliation.combineSupports(
              assertions.flatMap(({ supports }) => supports),
            ),
          });
      }
    }
    return { facts, withheld };
  }

  #group(facts: readonly FactProvenance[]): ReadonlyMap<string, FactProvenance[]> {
    const grouped = new Map<string, FactProvenance[]>();
    for (const fact of facts)
      this.#append(grouped, CanonicalIdentity.tuple([fact.subjectId, fact.predicateIri]), fact);
    return grouped;
  }

  #byValue(facts: readonly FactProvenance[]): Map<string, FactProvenance[]> {
    const grouped = new Map<string, FactProvenance[]>();
    for (const fact of facts) this.#append(grouped, CanonicalIdentity.serialize(fact.object), fact);
    return grouped;
  }

  /** Combines evidence for equivalent facts or associations within each independent support basis. */
  public static combineSupports(
    assertions: readonly AssertionSupport[],
  ): readonly AssertionSupport[] {
    const support = new Map<string, AssertionSupport>();
    for (const entry of assertions) {
      const key = CanonicalIdentity.tuple([entry.runId, entry.contextId ?? null, entry.basis]);
      const earlier = support.get(key)?.evidenceIds ?? [];
      support.set(key, {
        ...entry,
        evidenceIds: [...new Set([...earlier, ...entry.evidenceIds])].sort(),
      });
    }
    return [...support.keys()].sort().flatMap((key) => {
      const entry = support.get(key);
      return entry === undefined ? [] : [entry];
    });
  }

  #append<Value>(map: Map<string, Value[]>, key: string, value: Value): void {
    const entries = map.get(key) ?? [];
    entries.push(value);
    map.set(key, entries);
  }
}
