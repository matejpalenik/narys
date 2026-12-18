import { sql } from 'drizzle-orm';
import type { SirRecord } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

import type { PostgresSirDirectory } from './postgres-sir-directory';
import type { NarysTransaction } from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';

type Occurrence = { readonly record: SirRecord; readonly run: string | null };
type Address = { digest: string };

/** Private, reversible text encoding. A match in a literal is just bytes, never a reference. */
function encode(record: SirRecord) {
  let args = '';
  // Raw SOH is impossible in canonical JSON. Bind bare SHA-256 identity
  // terms (including repeated cleanup tokens) but keep content hashes local.
  let identityDigests: ReadonlySet<string> | undefined;
  const body = CanonicalIdentity.serialize(record).replace(
    /urn:narys:sir:record:([0-9a-f]{64})|\b(?:[0-9a-f]{40}|[0-9a-f]{64})\b/g,
    (token: string, digest: string | undefined) => {
      if (token === record.id) args += '00';
      else if (digest !== undefined) args += '20' + digest;
      else if (token.length === 40) args += '14' + token;
      else {
        identityDigests ??= new Set(record.identity.key.match(/\b[0-9a-f]{64}\b/g));
        if (!identityDigests.has(token)) return token;
        args += '40' + token;
      }
      return '\u0001';
    },
  );
  return {
    body,
    args: '\\x' + args,
    digest: CanonicalIdentity.sha256('narys:record-text:v1:' + body),
  };
}

/** Bind current public names to immutable text under the publication's workspace lock. */
export class PostgresSirRecordBlocks {
  public static async write(
    tx: NarysTransaction,
    directory: PostgresSirDirectory,
    occurrences: readonly Occurrence[],
  ): Promise<void> {
    const { workspace, key: snapshot } = directory;
    const pending = new Map<string, string>();
    const rows = occurrences.map(({ record, run }) => {
      const { body, args, digest } = encode(record);
      pending.set(digest, body);
      return { id: record.id, run, args, digest, position: directory.bind(record, digest) };
    });
    const blocks = await PostgresQuery.rows<Address>(
      tx,
      sql`
      SELECT encode(digest,'hex') AS digest
      FROM sir_record_block WHERE workspace_id=${workspace}
        AND digest=ANY(${sql.param([...pending.keys()].map((digest) => Buffer.from(digest, 'hex')))}::bytea[])`,
    );
    for (const { digest } of blocks) pending.delete(digest);
    if (pending.size) {
      await tx.execute(sql`
        INSERT INTO sir_record_block(workspace_id,digest,body)
        SELECT ${workspace},decode(digest,'hex'),body
        FROM unnest(${sql.param([...pending.keys()])}::text[],${sql.param([...pending.values()])}::text[]) AS b(digest,body)`);
    }
    await PostgresQuery.insertRows(
      tx,
      sql`INSERT INTO sir_record(snapshot_pk,record_id,block_workspace_id,block_digest,record_args,local_fact_run_v1,directory_position)`,
      rows.map(({ id, digest, args, run, position }) => [
        snapshot,
        id,
        workspace,
        '\\x' + digest,
        args,
        run,
        position,
      ]),
    );
  }
}
