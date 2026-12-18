import { sql } from 'drizzle-orm';
import type { FactProvenance, Snapshot } from '@narys/semantic-model';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import type { NarysTransaction } from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresSirDirectory } from './postgres-sir-directory';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';

type DirectoryEntry = { digest: string; sources: string[]; targets: string[] };
type Page = DirectoryEntry & { payload: string };
type ExcerptBinding = {
  span: string;
  revision: string;
  location: string;
  digest: string;
  bytes: Uint8Array;
};
export type BoundReference = { subjectId: string; predicateIri: string; targetId: string };

/** Array order is part of this private encoding. Never sort these arrays as SIR sets. */
class PageBuilder {
  public readonly sources = new Map<string, number>();
  public readonly targets = new Map<string, number>();
  public readonly classes: [number, string][] = [];
  public readonly references: [number, string, number, boolean][] = [];

  public position(ids: Map<string, number>, id: string): number {
    const position = ids.get(id) ?? ids.size + 1;
    ids.set(id, position);
    return position;
  }

  public finish(): Page {
    const payload = JSON.stringify({ classes: this.classes, references: this.references });
    return {
      payload,
      digest: CanonicalIdentity.sha256('narys:traversal:v1:' + payload),
      sources: [...this.sources.keys()],
      targets: [...this.targets.keys()],
    };
  }
}

/** Per-publication workspace directory. Reuse only immutable content, never a proof or a public id. */
export class PostgresSirPages {
  readonly #excerpts = new Map<string, string>();
  readonly #expected: string[] = [];
  readonly #facts = new Map<string, FactProvenance>();
  public readonly snapshotId: Snapshot['snapshotId'];
  #writtenIn: NarysTransaction | undefined;
  public readonly directory: PostgresSirDirectory;
  public constructor(
    readonly workspace: string,
    readonly key: string,
    snapshot: Snapshot,
  ) {
    this.directory = new PostgresSirDirectory(workspace, key, snapshot);
    this.snapshotId = snapshot.snapshotId;
  }

  /** Non-local deterministic references can share the same exact support as a direct assertion. */
  public collect(fact: FactProvenance, supports: FactProvenance['supports']): boolean {
    if (
      fact.object.kind !== 'iri' ||
      !this.directory.has(fact.object.value) ||
      CanonicalIdentity.serialize(fact.supports) !== CanonicalIdentity.serialize(supports)
    )
      return false;
    this.#facts.set(
      SirRdfStatements.key({
        subject: fact.subjectId,
        predicate: fact.predicateIri,
        object: fact.object,
      }),
      fact,
    );
    return true;
  }

  public async write(tx: NarysTransaction, snapshot: Snapshot): Promise<readonly FactProvenance[]> {
    if (snapshot.snapshotId !== this.snapshotId || this.#writtenIn)
      throw new SirIntegrityError(this.key, 'Invalid page publication');
    await this.directory.write(tx);
    await tx.execute(
      sql`INSERT INTO sir_index_state (snapshot_pk,index_version,status) VALUES (${this.key},'2','building')`,
    );
    const rows: Page[] = [];
    for (const page of this.#pages(snapshot)) {
      rows.push(page);
      if (rows.length === 64) await this.#flush(tx, rows);
    }
    if (rows.length) await this.#flush(tx, rows);
    this.#writtenIn = tx;
    // A supported superproperty may have no asserted edge in the traversal index.
    // Leave every unmatched candidate explicit, with its original support.
    return [...this.#facts.values()];
  }

  *#pages(snapshot: Snapshot): Generator<Page> {
    const ids = this.directory;
    const paths = new Map<string, string>();
    for (const record of snapshot.records)
      if (record.kind === 'SourceSpan') paths.set(record.id, record.path);
    let next = new PageBuilder();
    let previous: string | undefined;
    for (const { record, statements } of SirRdfStatements.bySubject(snapshot)) {
      // A file boundary limits displacement after an insertion. Only exact page bytes permit reuse.
      const path = paths.get(record.id) ?? paths.get(record.evidenceIds[0] ?? '');
      if (next.sources.size && (next.sources.size === 256 || path !== previous)) {
        yield next.finish();
        next = new PageBuilder();
      }
      previous = path;
      const types = statements.filter((s) => s.predicate === mapping.rdfType);
      for (const { object } of SirRdfStatements.closure(types)) {
        if (object.kind === 'iri')
          next.classes.push([next.position(next.sources, record.id), object.value]);
      }
      for (const s of statements) {
        if (s.object.kind !== 'iri' || !ids.has(s.object.value)) continue;
        if (next.references.length === 1024) {
          yield next.finish();
          next = new PageBuilder();
        }
        next.references.push([
          next.position(next.sources, record.id),
          s.predicate,
          next.position(next.targets, s.object.value),
          this.#facts.delete(SirRdfStatements.key(s)),
        ]);
      }
    }
    if (next.sources.size) yield next.finish();
  }

  async #flush(tx: NarysTransaction, rows: Page[]): Promise<void> {
    const pending = new Map(rows.map((row) => [row.digest, row.payload]));
    const known = await PostgresQuery.rows<{ digest: string }>(
      tx,
      sql`SELECT digest FROM sir_traversal_page
       WHERE workspace_id=${this.workspace} AND digest = ANY(${sql.param([...pending.keys()])}::text[])
         AND digest=encode(narys_sha256_text('narys:traversal:v1:'||payload::text),'hex')`,
    );
    for (const { digest } of known) pending.delete(digest);
    await PostgresQuery.insertRows(
      tx,
      sql`INSERT INTO sir_traversal_page (workspace_id,digest,payload)`,
      [...pending].map(([digest, payload]) => [this.workspace, digest, payload]),
    );
    const directory = rows.map(({ digest, sources, targets }) => {
      const page = this.#expected.length;
      this.#expected.push(CanonicalIdentity.sha256(JSON.stringify([digest, sources, targets])));
      return { page, digest, sources, targets };
    });
    await tx.execute(sql`INSERT INTO sir_traversal_binding (workspace_id,snapshot_pk,page_number,digest,sources,targets)
      SELECT ${this.workspace},${this.key},page,digest,sources,targets FROM json_to_recordset(${JSON.stringify(directory)}::json)
      AS d(page integer,digest text,sources text[],targets text[])`);
    rows.length = 0;
  }

  public async writeBlocks(tx: NarysTransaction, rows: readonly ExcerptBinding[]): Promise<void> {
    const pending = new Map<string, Uint8Array>();
    for (const { span, revision, location, digest, bytes } of rows) {
      this.#excerpts.set(
        span,
        CanonicalIdentity.sha256(
          CanonicalIdentity.serialize([revision, JSON.parse(location), digest], 'preserve'),
        ),
      );
      pending.set(digest, bytes);
    }
    const known = await PostgresQuery.rows<{ digest: string }>(
      tx,
      sql`
      SELECT excerpt_sha256 AS digest FROM sir_excerpt_block WHERE workspace_id=${this.workspace}
        AND excerpt_sha256=ANY(${sql.param([...pending.keys()])}::text[])
        AND excerpt_sha256=encode(sha256(bytes),'hex')`,
    );
    for (const { digest } of known) pending.delete(digest);
    await PostgresQuery.insertRows(
      tx,
      sql`INSERT INTO sir_excerpt_block (workspace_id,excerpt_sha256,bytes)`,
      [...pending].map(([digest, data]) => [
        this.workspace,
        digest,
        '\\x' + Buffer.from(data).toString('hex'),
      ]),
    );
  }

  async #verifyExcerpts(tx: NarysTransaction): Promise<void> {
    let after = '';
    for (;;) {
      const rows = await PostgresQuery.rows<{
        span: string;
        revision: string;
        location: unknown;
        digest: string;
        workspace: string;
      }>(
        tx,
        sql`
        SELECT span_id AS span,revision_id AS revision,location_json AS location,excerpt_sha256 AS digest,
          block_workspace_id AS workspace FROM sir_retained_excerpt WHERE snapshot_pk=${this.key}
          AND span_id>${after} ORDER BY span_id LIMIT 2048`,
      );
      for (const { span, revision, location, digest, workspace } of rows) {
        if (
          workspace !== this.workspace ||
          this.#excerpts.get(span) !==
            CanonicalIdentity.sha256(
              CanonicalIdentity.serialize([revision, location, digest], 'preserve'),
            )
        )
          throw new SirIntegrityError(this.key, 'Stored excerpt binding mismatch');
        this.#excerpts.delete(span);
        after = span;
      }
      if (rows.length < 2048) break;
    }
    if (this.#excerpts.size) throw new SirIntegrityError(this.key, 'Incomplete stored excerpts');
  }

  /** Check the stored roster in order under the seal lock. Page bytes and scope are constrained by PostgreSQL. */
  public async verify(tx: NarysTransaction): Promise<void> {
    if (tx !== this.#writtenIn)
      throw new SirIntegrityError(this.key, 'Missing page publication in this transaction');
    this.#writtenIn = undefined;
    await this.directory.verify(tx);
    await this.#verifyExcerpts(tx);
    let offset = 0;
    for (;;) {
      const rows = await PostgresQuery.rows<DirectoryEntry & { page: number }>(
        tx,
        sql`
        SELECT page_number AS page,digest,array_to_json(sources) AS sources,array_to_json(targets) AS targets
        FROM sir_traversal_binding WHERE snapshot_pk=${this.key} AND page_number >= ${offset}
        ORDER BY page_number LIMIT 128`,
      );
      for (const { page, digest, sources, targets } of rows) {
        if (
          page !== offset ||
          this.#expected[offset] !==
            CanonicalIdentity.sha256(JSON.stringify([digest, sources, targets]))
        )
          throw new SirIntegrityError(this.key, 'Stored traversal binding mismatch');
        offset++;
      }
      if (rows.length < 128) break;
    }
    if (offset !== this.#expected.length)
      throw new SirIntegrityError(this.key, 'Incomplete traversal directory');
  }
}
