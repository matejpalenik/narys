import { DatabaseSync, type SQLOutputValue, type StatementSync } from 'node:sqlite';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import {
  PostgresDatabase,
  type NarysTransaction,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

// The last SQLite migration history. Earlier storage used a different, non-canonical model.
const canonicalHistory = [
  {
    when: 1796473221695n,
    hash: 'b5b6db0802b5bc6317d588fb88c34376a606024e75fe92a95d02a60b682d53b7',
  },
  {
    when: 1796473226130n,
    hash: 'da3d001107baa8d54578b24d413d5098cba16c9f200cd091f7d497ecddeedcda',
  },
  {
    when: 1796499600000n,
    hash: '264b9e57b664aeaa7fd62b3f592a3f882596e9bf23a06ce14d8750765a691f49',
  },
];

const snapshotTables = [
  'architecture_workspace',
  'github_delivery',
  'repository_access_verification',
  'user',
  'verification',
  'account',
  'merge_integration',
  'merge_scan',
  'session',
  'sir_revision',
  'workspace_grant',
  'sir_snapshot',
  'sir_context',
  'sir_index_state',
  'sir_producer_run',
  'sir_record',
  'sir_scene_request',
  'sir_association',
  'sir_class_index',
  'sir_coverage',
  'sir_reference_index',
  'sir_assertion',
  'sir_coverage_gap',
  'sir_assertion_support',
  'sir_support_evidence',
] as const;
const dependentTables = ['sir_workspace_head', 'sir_worker_job', 'sir_comparison'] as const;
const tables = [...snapshotTables, ...dependentTables];
const destinationTables = [...tables, 'sir_completed_revision'] as const;

type Table = (typeof tables)[number];
type SourceRow = Record<string, SQLOutputValue>;
type ImportValue = string | null;
type TargetColumn = { readonly column_name: string; readonly data_type: string };

// Match the defaults of PostgreSQL migrations 0007 and 0009 for the frozen SQLite histories.
const postgresDefaults: Readonly<Partial<Record<Table, Readonly<Record<string, string>>>>> = {
  architecture_workspace: { published: '0', publication_generation: '1' },
  sir_snapshot: { storage_version: '1', record_version: '1' },
  sir_worker_job: { attempt_generation: '1' },
};

/** A data-preservation check that can be printed without revealing imported values. */
export class SqliteCutoverError extends Error {}

/** Counts that the source and committed PostgreSQL destination agree on. */
export interface SqliteCutoverResult {
  readonly tables: ReadonlyMap<Table, string>;
  readonly sealedSnapshots: number;
}

/** One-time copy from a consistent canonical SQLite backup into an empty PostgreSQL database. */
export class SqliteCutover {
  public static async import(
    sourceFile: string,
    destination: string,
  ): Promise<SqliteCutoverResult> {
    const database = PostgresDatabase.open(destination);
    let source: DatabaseSync | undefined;
    try {
      const backup = new DatabaseSync(sourceFile, { readOnly: true });
      source = backup;
      backup.exec('BEGIN');
      const metadata = this.#readHistory(backup);
      await database.verify();
      return await PostgresDatabase.transaction(database.db, async (tx) => {
        await tx.execute(
          sql`LOCK TABLE ${sql.join(destinationTables.map(sql.identifier), sql`, `)} IN SHARE ROW EXCLUSIVE MODE`,
        );
        for (const table of destinationTables) {
          if ((await this.#count(tx, table)) !== '0') {
            throw new SqliteCutoverError(
              `Destination already has application rows in ${table}. Use an empty migrated database.`,
            );
          }
        }
        const counts = new Map<Table, string>();
        for (const table of snapshotTables)
          counts.set(table, await this.#copy(tx, backup, table, metadata));
        const sealedSnapshots = await this.#reseal(tx, backup);
        for (const table of dependentTables)
          counts.set(table, await this.#copy(tx, backup, table, metadata));
        await this.#restoreCompletedRevisions(tx);
        await this.#restorePendingHeads(tx, backup);
        // Drain deferred foreign-key trigger events before altering an identity on these tables.
        await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        await this.#restartIdentity(tx, 'github_delivery', 'sequence', metadata.deliverySequence);
        await this.#restartIdentity(tx, 'sir_snapshot', 'snapshot_pk', 0n);
        return { tables: counts, sealedSnapshots };
      });
    } finally {
      source?.close();
      await database.close();
    }
  }

  static #readHistory(source: DatabaseSync): { legacy: boolean; deliverySequence: bigint } {
    if (!source.prepare("SELECT 1 FROM sqlite_schema WHERE name = '__drizzle_migrations'").get()) {
      throw new SqliteCutoverError('Source is missing the canonical SQLite migration history.');
    }
    const applied = this.#statement(
      source,
      'SELECT created_at, hash FROM __drizzle_migrations ORDER BY created_at',
    ).all();
    if (
      applied.length < 2 ||
      applied.length > canonicalHistory.length ||
      applied.some((row, index) => {
        const expected = canonicalHistory[index];
        return row.created_at !== expected?.when || row.hash !== expected?.hash;
      })
    ) {
      throw new SqliteCutoverError(
        'Source has an unsupported SQLite migration history. Keep it as an archive.',
      );
    }
    if (
      source.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
      source.prepare('PRAGMA foreign_key_check').get()
    ) {
      throw new SqliteCutoverError('Source SQLite integrity or foreign-key checks failed.');
    }
    const legacy = applied.length === 2;
    if (
      legacy &&
      source
        .prepare(
          "SELECT 1 FROM sir_worker_job WHERE state = 'queued' AND submission_digest IS NOT NULL LIMIT 1",
        )
        .get()
    ) {
      throw new SqliteCutoverError(
        'Reconcile queued legacy semantic submissions with the last SQLite worker before cutover.',
      );
    }
    const sequence = this.#statement(
      source,
      "SELECT seq FROM sqlite_sequence WHERE name = 'github_delivery'",
    ).get()?.seq;
    const deliverySequence = sequence === undefined ? 0n : this.#integer(sequence);
    return { legacy, deliverySequence };
  }

  static async #copy(
    tx: NarysTransaction,
    source: DatabaseSync,
    table: Table,
    { legacy }: { readonly legacy: boolean },
  ): Promise<string> {
    const columns = await PostgresQuery.rows<TargetColumn>(
      tx,
      sql`
      SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${table} AND is_generated = 'NEVER'
        AND (table_name <> 'sir_record' OR column_name IN ('snapshot_pk','record_id','payload'))
      ORDER BY ordinal_position`,
    );
    if (columns.length === 0)
      throw new SqliteCutoverError(`Destination is missing table ${table}.`);
    const sourceList = columns
      .map(({ column_name }) => {
        const identifier = pg.escapeIdentifier(column_name);
        const value =
          legacy && table === 'sir_worker_job' && column_name === 'outcome_json'
            ? 'NULL'
            : postgresDefaults[table]?.[column_name];
        return value === undefined ? identifier : `${value} AS ${identifier}`;
      })
      .join(', ');
    const revisions =
      table === 'sir_workspace_head'
        ? this.#statement(
            source,
            'SELECT revision_identifier FROM sir_snapshot WHERE snapshot_pk = ?',
          )
        : undefined;
    const query = this.#statement(
      source,
      `SELECT ${sourceList} FROM ${pg.escapeIdentifier(table)}`,
    );
    const insert = sql`INSERT INTO ${sql.identifier(table)} (${sql.join(
      columns.map(({ column_name }) => sql.identifier(column_name)),
      sql`, `,
    )})`;
    let batch: ImportValue[][] = [];
    let copied = 0n;
    let sample: SourceRow | undefined;
    for (const original of query.iterate()) {
      sample ??= original;
      const row = { ...original };
      if (table === 'sir_snapshot') {
        row.state = 'building';
        row.sealed_at = null;
      }
      if (table === 'sir_workspace_head' && row.active_snapshot_pk != null) {
        const active = this.#integer(row.active_snapshot_pk);
        const revision = revisions?.get(active)?.revision_identifier;
        if (typeof revision !== 'string')
          throw new SqliteCutoverError('Source head references a missing snapshot.');
        const activated = this.#integer(row.activated_generation);
        if (activated === row.target_generation && revision !== row.desired_revision_identifier) {
          throw new SqliteCutoverError('Source head does not match the activated revision.');
        }
        row.desired_revision_identifier = revision;
        row.target_generation = activated;
      }
      batch.push(columns.map((column) => this.#value(row[column.column_name], column)));
      copied++;
      if (batch.length === 250) {
        await PostgresQuery.insertRows(tx, insert, batch);
        batch = [];
      }
    }
    await PostgresQuery.insertRows(tx, insert, batch);
    const count = await this.#count(tx, table);
    if (count !== String(copied)) throw new SqliteCutoverError(`Row count differs for ${table}.`);
    if (sample !== undefined && table !== 'sir_snapshot' && table !== 'sir_workspace_head') {
      await this.#verifySample(tx, table, columns, sample);
    }
    return count;
  }

  static async #count(
    tx: NarysTransaction,
    table: (typeof destinationTables)[number],
  ): Promise<string | undefined> {
    const row = await PostgresQuery.first<{ count: string }>(
      tx,
      sql`SELECT count(*)::text AS count FROM ${sql.identifier(table)}`,
    );
    return row?.count;
  }

  static async #verifySample(
    tx: NarysTransaction,
    table: Table,
    columns: readonly TargetColumn[],
    sample: SourceRow,
  ): Promise<void> {
    const comparisons = columns.map((column) => {
      const name = sql.identifier(column.column_name);
      const value = this.#value(sample[column.column_name], column);
      return column.data_type === 'json'
        ? sql`${name}::text IS NOT DISTINCT FROM ${value}`
        : sql`${name} IS NOT DISTINCT FROM ${value}`;
    });
    const found = await PostgresQuery.first(
      tx,
      sql`SELECT 1 FROM ${sql.identifier(table)} WHERE ${sql.join(comparisons, sql` AND `)} LIMIT 1`,
    );
    if (found === undefined)
      throw new SqliteCutoverError(`Representative row differs for ${table}.`);
  }

  static async #reseal(tx: NarysTransaction, source: DatabaseSync): Promise<number> {
    const snapshots = new PostgresSirRows(new SirSnapshotSchema());
    const verification = new PostgresSirSealVerification(snapshots);
    const query = this.#statement(
      source,
      `SELECT snapshot_pk, sealed_at, workspace_id, snapshot_id, admission_mode, admission_receipt_digest
      FROM sir_snapshot WHERE state = 'sealed'`,
    );
    let sealed = 0;
    for (const row of query.iterate()) {
      const key = String(this.#integer(row.snapshot_pk));
      const result = await tx.execute(
        sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = ${String(this.#integer(row.sealed_at))} WHERE snapshot_pk = ${key}`,
      );
      if (result.rowCount !== 1)
        throw new SqliteCutoverError('A source snapshot could not be sealed.');
      if (
        row.admission_mode === 'production' &&
        typeof row.workspace_id === 'string' &&
        typeof row.snapshot_id === 'string' &&
        typeof row.admission_receipt_digest === 'string'
      ) {
        await verification.verifyAndStamp(tx, {
          workspaceId: row.workspace_id,
          snapshotKey: key,
          snapshotId: CanonicalIdentity.decodeSnapshotId(row.snapshot_id),
          authority: { kind: 'trusted-history', expectedReceipt: row.admission_receipt_digest },
        });
      } else {
        await snapshots.read(tx, key);
      }
      sealed++;
    }
    return sealed;
  }

  static async #restoreCompletedRevisions(tx: NarysTransaction): Promise<void> {
    // The PostgreSQL migration ran before the historical jobs were copied.
    await tx.execute(sql`
      INSERT INTO sir_completed_revision (
        workspace_id, revision_identifier, attempt_generation, snapshot_id, declarations_json, outcome_json
      )
      SELECT j.workspace_id, j.revision_identifier, j.attempt_generation, j.snapshot_id,
        j.declarations_json, j.outcome_json
      FROM sir_worker_job j
      JOIN sir_snapshot s ON s.workspace_id = j.workspace_id AND s.snapshot_id = j.snapshot_id
        AND s.revision_identifier = j.revision_identifier
      WHERE j.state = 'complete' AND s.state = 'sealed' AND s.admission_mode = 'production'`);
  }

  static async #restorePendingHeads(tx: NarysTransaction, source: DatabaseSync): Promise<void> {
    const query = this.#statement(
      source,
      `SELECT workspace_id, desired_revision_identifier, target_generation
      FROM sir_workspace_head WHERE active_snapshot_pk IS NOT NULL AND activated_generation < target_generation`,
    );
    for (const row of query.iterate()) {
      const result = await tx.execute(sql`UPDATE sir_workspace_head
        SET desired_revision_identifier = ${row.desired_revision_identifier}, target_generation = ${String(this.#integer(row.target_generation))}
        WHERE workspace_id = ${row.workspace_id}`);
      if (result.rowCount !== 1)
        throw new SqliteCutoverError('A source workspace head could not be restored.');
    }
  }

  static async #restartIdentity(
    tx: NarysTransaction,
    table: 'github_delivery' | 'sir_snapshot',
    column: 'sequence' | 'snapshot_pk',
    previous: bigint,
  ): Promise<void> {
    const field = sql.identifier(column);
    const relation = sql.identifier(table);
    const row = await PostgresQuery.first<{ high: string | null }>(
      tx,
      sql`SELECT max(${field}) AS high FROM ${relation}`,
    );
    const maximum = BigInt(row?.high ?? '0');
    const next = (maximum > previous ? maximum : previous) + 1n;
    await tx.execute(
      sql`ALTER TABLE ${relation} ALTER COLUMN ${field} RESTART WITH ${sql.raw(String(next))}`,
    );
  }

  static #statement(source: DatabaseSync, query: string): StatementSync {
    const statement = source.prepare(query);
    statement.setReadBigInts(true);
    return statement;
  }

  static #value(value: SQLOutputValue | undefined, column: TargetColumn): ImportValue {
    if (value === null) return null;
    if (column.data_type === 'boolean') {
      if (value === 1n) return 'true';
      if (value === 0n) return 'false';
    } else if (column.data_type === 'timestamp with time zone') {
      return new Date(Number(this.#integer(value))).toISOString();
    } else if (column.data_type === 'integer' || column.data_type === 'bigint') {
      const integer = this.#integer(value);
      if (column.column_name.endsWith('_at') && !Number.isSafeInteger(Number(integer))) {
        throw new SqliteCutoverError(
          'A source epoch timestamp is outside JavaScript’s safe integer range.',
        );
      }
      return String(integer);
    } else if (typeof value === 'string') {
      return value;
    }
    throw new SqliteCutoverError(`Unsupported source value for ${column.column_name}.`);
  }

  static #integer(value: SQLOutputValue | undefined): bigint {
    if (typeof value !== 'bigint')
      throw new SqliteCutoverError('Expected an integer in the source SQLite backup.');
    return value;
  }
}
