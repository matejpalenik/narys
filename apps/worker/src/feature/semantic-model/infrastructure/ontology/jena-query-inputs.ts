import { createHash } from 'node:crypto';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

/**
 * These exact queries use fixed predicate IRIs (including paths and the closed
 * backend VALUES list). They observe record IRIs only through equality and joins.
 * The reviewed federation does not name a record. A different program gets no plan.
 */
const relationships = 'beca4111bb02ed22b9a483d5da7bc79d742083176ae0c98c9f4cc7e75629295c';
const workflow = '102e103344d1ae0eae287938f3af9eafaee9d931fa14bb5c1081c9d5d7adedea';
const backend = 'd6b821fe489962d7b1aee3c12499078138cb2417d1e52f2cdce95152a339cb21';

/** A complete projection of a reviewed program's reads on the closed instance.
 * Preserve order conservatively. A reordered stream can cost an extra check. */
export class JenaQueryInputs {
  public readonly predicates: ReadonlySet<string>;
  readonly #hash = createHash('sha256');
  readonly #names = new Map<string, number>();
  #chunk = '';

  private constructor(query: string, digest: string) {
    // All absolute UUIDs, including constants, are a conservative superset
    // of the predicates in these three programs. Include the two prefixed paths.
    const predicates = new Set(
      [...query.matchAll(/<urn:uuid:[^>]+>/g)].map(([iri]) => iri.slice(1, -1)),
    );
    if (digest === relationships) {
      predicates.add('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
      predicates.add('http://www.w3.org/2000/01/rdf-schema#subClassOf');
    }
    this.predicates = predicates;
    this.#hash.update('narys:query-inputs:v1\0' + digest + '\0');
  }

  public static compile(query: string): JenaQueryInputs | undefined {
    const id = CanonicalIdentity.sha256(query);
    if (id !== relationships && id !== workflow && id !== backend) return undefined;
    return new JenaQueryInputs(query, id);
  }

  /** The object is the exact N-Triples term passed to RIOT. Never rename a literal. */
  public add(subject: string, predicate: string, term: string): void {
    if (!this.predicates.has(predicate)) return;
    const s = this.#name(subject);
    const o = term.startsWith('<urn:narys:sir:record:') ? this.#name(term.slice(1, -1)) : term;
    this.#chunk += s + ' <' + predicate + '> ' + o + ' .\n';
    if (this.#chunk.length >= 65536) {
      this.#hash.update(this.#chunk);
      this.#chunk = '';
    }
  }

  #name(iri: string): string {
    if (!/^urn:narys:sir:record:[a-f0-9]{64}$/.test(iri)) return '<' + iri + '>';
    let index = this.#names.get(iri);
    if (index === undefined) {
      index = this.#names.size;
      this.#names.set(iri, index);
    }
    return '_:r' + index;
  }

  public digest(): string {
    this.#names.clear();
    return this.#hash.update(this.#chunk).digest('hex');
  }
}
