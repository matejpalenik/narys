import { hash } from 'node:crypto';
import { open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Snapshot } from '@narys/semantic-model';
import {
  SirRdfStatements,
  type SirRdfStatement,
} from '@narys/semantic-model/domain/sir-rdf-statements';

export type OntologyGraph = Pick<Snapshot, 'ontology' | 'records' | 'associations'>;

const record = 'urn:narys:sir:record:';
const slot = 'urn:narys:slot:';

/**
 * A slot is only a storage address. Shuffling all records, or replacing a file at
 * the same path, must not change the graph seen by a query. Compare the complete
 * closed subject, with every record-valued endpoint expressed in current slots.
 */
export class JenaGraphDelta {
  readonly #slots = new Map<string, string>();
  readonly #next = new Map<string, string>();
  readonly #previous: ReadonlyMap<string, string>;
  #retained = 0;
  #triples = 0;
  #written = 0;

  public constructor(graph: OntologyGraph, previous: ReadonlyMap<string, string>) {
    this.#previous = previous;
    const paths = new Map<string, string>();
    for (const r of graph.records) if (r.kind === 'SourceSpan') paths.set(r.id, r.path);
    // Keep an insertion local to its file and kind. No semantic identity depends on order.
    const counts = new Map<string, number>();
    for (const r of graph.records) {
      if (!/^urn:narys:sir:record:[a-f0-9]{64}$/.test(r.id) || this.#slots.has(r.id))
        throw new Error('Invalid graph subject');
      const path = r.kind === 'SourceSpan' ? r.path : paths.get(r.evidenceIds[0] ?? '');
      const group = JSON.stringify([r.kind, path]);
      const index = counts.get(group) ?? 0;
      counts.set(group, index + 1);
      this.#slots.set(r.id, hash('sha256', group + index, 'hex'));
    }
  }

  public get fingerprints(): ReadonlyMap<string, string> {
    return this.#next;
  }

  public get counts() {
    return {
      subjects: this.#next.size,
      retained: this.#retained,
      triples: this.#triples,
      written: this.#written,
    };
  }

  /** The name table covers every subject, including unchanged and newly empty files. */
  public async write(
    directory: string,
    graph: OntologyGraph,
    encode: (statement: SirRdfStatement) => string,
    signal?: AbortSignal,
  ): Promise<void> {
    const changes = await open(join(directory, 'changes.nt'), 'wx');
    try {
      let chunk = '';
      for (const { record: r, statements } of SirRdfStatements.bySubject(graph)) {
        const key = this.#slots.get(r.id);
        if (!key || this.#next.has(key)) throw new Error('Ambiguous graph slot');
        const closed = SirRdfStatements.closure(statements);
        this.#triples += closed.length;
        const values: string[] = [];
        for (const s of closed) {
          const term = encode(s);
          let value = term;
          if (s.object.kind === 'iri') {
            if (s.object.value.startsWith(slot)) throw new Error('Reserved graph identifier');
            const address = this.#slots.get(s.object.value);
            if (address) value = '<' + slot + address + '>';
          }
          values.push('<' + s.predicate + '> ' + value + ' .\n');
        }
        const digest = hash('sha256', values.join(''), 'hex');
        this.#next.set(key, digest);
        if (digest === this.#previous.get(key)) this.#retained++;
        else {
          this.#written += values.length;
          for (const value of values) chunk += '<' + slot + key + '> ' + value;
        }
        if (chunk.length >= 262144) {
          await changes.writeFile(chunk);
          chunk = '';
        }
        signal?.throwIfAborted();
      }
      if (chunk) await changes.writeFile(chunk);
    } finally {
      await changes.close();
    }
    await writeFile(join(directory, 'subjects'), this.#manifest());
    this.#slots.clear();
  }

  *#manifest(): Generator<string> {
    let rows = '';
    for (const [id, key] of this.#slots) {
      const digest = this.#next.get(key);
      if (!digest) throw new Error('Missing graph subject');
      const action = digest === this.#previous.get(key) ? '=' : '+';
      rows += action + key + id.slice(record.length) + '\n';
      if (rows.length >= 262144) {
        yield rows;
        rows = '';
      }
    }
    if (rows) yield rows;
  }
}
