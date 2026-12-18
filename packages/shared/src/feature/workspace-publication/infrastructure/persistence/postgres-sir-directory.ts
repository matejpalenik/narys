import { sql, type SQL } from 'drizzle-orm';
import type { Snapshot, SirRecord } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import type { NarysTransaction } from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';

// Private directory v1. A slot never leaves its snapshot. Each posting is
// the signed distance from the indexed subject to a matching record.
const width = 128;
const chunk = 256;
type Relation = 'owner' | 'root' | 'parent' | 'source' | 'target' | 'guard' | 'region' | 'caller';
type Links = Partial<Record<Relation, number[]>>;
type Binding = { page: number; member: number; relation: string; part: number; digest: string };
type Page = Binding & { payload: string };

function page(
  pageNumber: number,
  member: number,
  relation: string,
  part: number,
  content: unknown,
): Page {
  const payload = JSON.stringify(content);
  return {
    page: pageNumber,
    member,
    relation,
    part,
    payload,
    digest: CanonicalIdentity.sha256('narys:directory:v1:' + payload),
  };
}

/** A file boundary limits displacement. Only exact directory bytes authorize reuse. */
export class PostgresSirDirectory {
  readonly #positions = new Map<string, number>();
  readonly #members: string[][] = [];
  readonly #links = new Map<number, Links>();
  readonly #expected: Binding[] = [];
  public constructor(
    readonly workspace: string,
    readonly key: string,
    snapshot: Snapshot,
  ) {
    const paths = new Map<string, string>();
    for (const r of snapshot.records) if (r.kind === 'SourceSpan') paths.set(r.id, r.path);
    const groups = new Map<string | undefined, SirRecord[]>();
    for (const r of snapshot.records) {
      const file = paths.get(r.id) ?? paths.get(r.evidenceIds[0] ?? '');
      const group = groups.get(file);
      if (group) group.push(r);
      else groups.set(file, [r]);
    }
    for (const records of groups.values()) {
      for (let i = 0; i < records.length; i += width) {
        const first = this.#members.length * width;
        const slice = records.slice(i, i + width);
        this.#members.push(new Array<string>(slice.length));
        slice.forEach((r, slot) => this.#positions.set(r.id, first + slot));
      }
    }
  }

  public has(id: string): boolean {
    return this.#positions.has(id);
  }

  #position(id: string): number {
    const value = this.#positions.get(id);
    if (value === undefined) throw new SirIntegrityError(id, 'Unbound directory member');
    return value;
  }

  /** Index only canonical endpoints. Relative placement never establishes a link. */
  public bind(record: SirRecord, digest: string): number {
    const pos = this.#position(record.id);
    const members = this.#members[Math.floor(pos / width)];
    if (!members) throw new SirIntegrityError(record.id, 'Unbound directory page');
    members[pos % width] = digest;
    const add = (relation: Relation, id: string | undefined) => {
      if (id === undefined) return;
      const subject = this.#position(id);
      let links = this.#links.get(subject);
      if (!links) {
        links = {};
        this.#links.set(subject, links);
      }
      (links[relation] ??= []).push(pos - subject);
    };
    if ('ownerId' in record && record.ownerId) {
      add('owner', record.ownerId);
      if ('placement' in record && record.placement?.kind === 'root') add('root', record.ownerId);
      if ('guardId' in record) add('guard', record.guardId);
    }
    if ('placement' in record && record.placement && 'parentId' in record.placement)
      add('parent', record.placement.parentId);
    if (record.kind === 'ControlFlowTransition') {
      add('source', record.sourceId);
      add('target', record.targetId);
    }
    if ((record.kind === 'ControlPoint' || record.kind === 'BehaviorGroup') && 'regionId' in record)
      add('region', record.regionId);
    if (record.kind === 'CallSite') add('caller', record.callerId);
    return pos;
  }

  *#pages(): Generator<Page> {
    for (const [number, members] of this.#members.entries()) {
      const lookups: Links[] = [];
      for (const slot of members.keys()) {
        const pos = number * width + slot;
        const links = this.#links.get(pos) ?? {};
        this.#links.delete(pos);
        for (const [name, offsets] of Object.entries(links)) {
          for (let i = chunk; i < offsets.length; i += chunk)
            yield page(number, slot, name, i / chunk, offsets.slice(i, i + chunk));
          if (offsets.length > chunk) offsets.length = chunk;
        }
        lookups.push(links);
      }
      yield page(number, -1, '', 0, { members, lookups });
    }
  }

  public async write(tx: NarysTransaction): Promise<void> {
    const rows: Page[] = [];
    for (const p of this.#pages()) {
      rows.push(p);
      if (rows.length === 64) await this.#flush(tx, rows);
    }
    if (rows.length) await this.#flush(tx, rows);
  }

  async #flush(tx: NarysTransaction, rows: Page[]): Promise<void> {
    const pending = new Map(rows.map((p) => [p.digest, p.payload]));
    const known = await PostgresQuery.rows<{ digest: string }>(
      tx,
      sql`
      SELECT encode(digest,'hex') AS digest FROM sir_directory_page
      WHERE workspace_id=${this.workspace} AND digest=ANY(${sql.param([...pending.keys()].map((d) => Buffer.from(d, 'hex')))}::bytea[])`,
    );
    for (const old of known) pending.delete(old.digest);
    await PostgresQuery.insertRows(
      tx,
      sql`INSERT INTO sir_directory_page(workspace_id,digest,payload)`,
      [...pending].map(([digest, payload]) => [this.workspace, '\\x' + digest, payload]),
    );
    const bindings = rows.map(({ page, member, relation, part, digest }) => {
      this.#expected.push({ page, member, relation, part, digest });
      return [this.key, this.workspace, page, member, relation, part, '\\x' + digest];
    });
    await PostgresQuery.insertRows(
      tx,
      sql`INSERT INTO sir_directory_binding
      (snapshot_pk,workspace_id,page_number,member,relation,part,digest)`,
      bindings,
    );
    rows.length = 0;
  }

  public async verify(tx: NarysTransaction): Promise<void> {
    // Check both sides after sealing. A valid block or even an identical
    // canonical export does not certify the permutation of public ids.
    let after = -1;
    for (;;) {
      const records = await PostgresQuery.rows<{ id: string; pos: number; digest: string }>(
        tx,
        sql`
        SELECT record_id AS id,directory_position::float8 AS pos,encode(block_digest,'hex') AS digest FROM sir_record
        WHERE snapshot_pk=${this.key} AND directory_position>${after}
        ORDER BY directory_position LIMIT 4096`,
      );
      for (const { id, pos, digest } of records) {
        if (
          this.#positions.get(id) !== pos ||
          this.#members[Math.floor(pos / width)]?.[pos % width] !== digest
        )
          throw new SirIntegrityError(id, 'Stored directory position mismatch');
        this.#positions.delete(id);
        after = pos;
      }
      if (records.length < 4096) break;
    }
    if (this.#positions.size) throw new SirIntegrityError(this.key, 'Missing directory position');
    this.#members.length = 0;
    // Bindings are small. Stream in primary-key order including overflow chunks.
    this.#expected.sort(
      (a, b) =>
        a.page - b.page ||
        a.member - b.member ||
        (a.relation < b.relation ? -1 : a.relation > b.relation ? 1 : 0) ||
        a.part - b.part,
    );
    let offset = 0;
    for (;;) {
      const last = this.#expected[offset - 1];
      const cursor = last
        ? sql`AND (page_number,member,relation,part)>(${last.page},${last.member},${last.relation},${last.part})`
        : sql.empty();
      const bindings = await PostgresQuery.rows<Binding>(
        tx,
        sql`
        SELECT page_number::float8 AS page,member,relation,part,encode(digest,'hex') AS digest
        FROM sir_directory_binding WHERE snapshot_pk=${this.key} ${cursor}
        ORDER BY page_number,member,relation,part LIMIT 512`,
      );
      for (const row of bindings) {
        const want = this.#expected[offset++];
        if (
          !want ||
          row.digest !== want.digest ||
          row.page !== want.page ||
          row.relation !== want.relation ||
          row.part !== want.part ||
          row.member !== want.member
        )
          throw new SirIntegrityError(this.key, 'Stored directory binding mismatch');
      }
      if (bindings.length < 512) break;
    }
    if (offset !== this.#expected.length)
      throw new SirIntegrityError(this.key, 'Incomplete directory bindings');
  }

  /** Keep each probe on the authorized snapshot's primary keys. Do not
   * traverse other members' continuations, even for an exhausted budget. */
  public static lookup(
    this: void,
    snapshot: string,
    list: SQL,
    relations: readonly Relation[],
  ): SQL {
    return sql`
      SELECT found.record_json AS payload
      FROM (
        SELECT directory_position AS pos, directory_position / 128 AS page,
               (directory_position % 128)::int AS slot
        FROM sir_record
        WHERE snapshot_pk=${snapshot} AND record_id IN (${list}) AND directory_position IS NOT NULL
        OFFSET 0
      ) a
      CROSS JOIN unnest(${sql.param(relations)}::text[]) AS requested(tag)
      CROSS JOIN LATERAL (
        SELECT p.payload->'lookups'->a.slot->requested.tag AS offsets
        FROM sir_directory_binding b JOIN sir_directory_page p USING(workspace_id,digest)
        WHERE b.snapshot_pk=${snapshot} AND b.page_number=a.page AND b.member=-1 AND b.relation='' AND b.part=0
        UNION ALL
        SELECT p.payload AS offsets
        FROM sir_directory_binding b JOIN sir_directory_page p USING(workspace_id,digest)
        WHERE b.snapshot_pk=${snapshot} AND b.page_number=a.page AND b.member=a.slot AND b.relation=requested.tag
        OFFSET 0
      ) matches
      CROSS JOIN LATERAL json_array_elements_text(matches.offsets) hit(delta)
      CROSS JOIN LATERAL (
        SELECT record_json FROM sir_resolved_record
        WHERE snapshot_pk=${snapshot} AND directory_position=a.pos+hit.delta::bigint
        LIMIT 1
      ) found`;
  }
}
