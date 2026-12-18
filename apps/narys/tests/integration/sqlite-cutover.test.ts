import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { expect, it } from 'vitest';
import { user } from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SqliteCutover } from '../../scripts/sqlite-cutover/import-snapshot';
import { PostgresTestDatabase } from '../support/postgres-test-database';

const initial = 'a'.repeat(40);
const firstHistory = 'b5b6db0802b5bc6317d588fb88c34376a606024e75fe92a95d02a60b682d53b7';
const secondHistory = 'da3d001107baa8d54578b24d413d5098cba16c9f200cd091f7d497ecddeedcda';
const thirdHistory = '264b9e57b664aeaa7fd62b3f592a3f882596e9bf23a06ce14d8750765a691f49';

type SourceColumn = { table_name: string; column_name: string; data_type: string };

class SqliteBackupFixture {
  private constructor() {}

  /** Builds a SQLite cutover input from application rows using the former scalar representations. */
  public static async writeBackup(
    this: void,
    path: string,
    fixture: PostgresTestDatabase,
    legacy: boolean,
  ): Promise<void> {
    const source = new DatabaseSync(path);
    try {
      source.exec('CREATE TABLE __drizzle_migrations (created_at INTEGER, hash TEXT)');
      const journal = source.prepare('INSERT INTO __drizzle_migrations VALUES (?, ?)');
      journal.run(1796473221695, firstHistory);
      journal.run(1796473226130, secondHistory);
      if (!legacy) journal.run(1796499600000, thirdHistory);
      const columns = await fixture.db.execute<SourceColumn>(sql`
      SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND is_generated = 'NEVER'
      ORDER BY table_name, ordinal_position`);
      const grouped = Map.groupBy(columns.rows, ({ table_name }) => table_name);
      for (const [table, definition] of grouped) {
        const fields = definition.filter(({ column_name }) => {
          if (
            table === 'sir_snapshot' &&
            ['record_version', 'storage_version'].includes(column_name)
          )
            return false;
          if (table === 'sir_record')
            return ['snapshot_pk', 'record_id', 'payload'].includes(column_name);
          if (table === 'architecture_workspace')
            return !['published', 'publication_generation'].includes(column_name);
          if (table === 'sir_worker_job')
            return (
              column_name !== 'attempt_generation' && !(legacy && column_name === 'outcome_json')
            );
          return true;
        });
        const names = fields.map(({ column_name }) => pg.escapeIdentifier(column_name));
        const types = fields.map(({ data_type, column_name }) => {
          if (column_name === 'sequence') return 'INTEGER PRIMARY KEY AUTOINCREMENT';
          return ['integer', 'bigint', 'boolean', 'timestamp with time zone'].includes(data_type)
            ? 'INTEGER'
            : 'TEXT';
        });
        source.exec(
          `CREATE TABLE ${pg.escapeIdentifier(table)} (${names.map((column, index) => `${column} ${types[index]}`).join(', ')})`,
        );
        const { rows } = await fixture.db.$client.query<Record<string, string | null>>(
          `SELECT ${names.map((column) => `${column}::text AS ${column}`).join(', ')} FROM ${pg.escapeIdentifier(table)}`,
        );
        const insert = source.prepare(
          `INSERT INTO ${pg.escapeIdentifier(table)} VALUES (${fields.map(() => '?').join(', ')})`,
        );
        for (const row of rows) {
          insert.run(
            ...fields.map(({ column_name, data_type }): SQLInputValue => {
              const value = row[column_name];
              if (value == null) return null;
              if (data_type === 'boolean') return value === 'true' ? 1 : 0;
              if (data_type === 'timestamp with time zone') return new Date(value).getTime();
              if (data_type === 'integer' || data_type === 'bigint') return BigInt(value);
              return value;
            }),
          );
        }
      }
      // SQLite retains its high-water mark after a delivery has been removed.
      source.exec("INSERT INTO sqlite_sequence (name, seq) VALUES ('github_delivery', 250)");
    } finally {
      source.close();
    }
  }
}

it.each([
  { history: 'two migrations', legacy: true },
  { history: 'three migrations', legacy: false },
])(
  'imports canonical history with $history and rolls back an invalid copy',
  async ({ legacy }) => {
    const original = await PostgresTestDatabase.create();
    const target = await PostgresTestDatabase.create();
    const directory = mkdtempSync(join(tmpdir(), 'narys-cutover-test-'));
    const backup = join(directory, 'source.sqlite');
    try {
      const schema = new SirSnapshotSchema();
      const path = 'example.ts';
      const bytes = Buffer.from('export function entry() { return 1; }');
      const golden = new TypeScriptSirAnalysis()
        .extract({
          origin: { repository: 'sample/repository', revision: initial },
          files: [{ path, bytes }],
          startedAt: '2026-12-05T00:00:00Z',
        })
        .candidate();
      const declarations = SirRevisionDeclarations.collect(golden, new Map([[path, bytes]]));
      const storedDeclarations = CanonicalIdentity.serialize(declarations);
      const outcome = legacy ? null : { status: 'failed' };
      const source = golden.records.find(({ id }) => id === golden.sourceRevisionId);
      if (source?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture revision.');
      const { db } = original;
      const instant = new Date('2026-12-05T05:42:33.123+01:00');
      await db.insert(user).values({
        id: 'existing-owner',
        name: 'Owner',
        email: 'owner@example.test',
        emailVerified: true,
        createdAt: instant,
        updatedAt: instant,
      });
      await db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path, initial_revision, configured_by, created_at)
        VALUES ('workspace', ${source.repositoryIdentifier}, 'sample', 'repository', 'https://github.com/sample/repository', '.', ${initial}, 'existing-owner', 1)`);
        await tx.execute(
          sql`INSERT INTO workspace_grant VALUES ('grant', 'workspace', 'existing-owner', 'maintainer', 1)`,
        );
        await tx.execute(sql`INSERT INTO sir_worker_job (workspace_id, revision_identifier, created_at, next_attempt_at)
        VALUES ('workspace', ${source.revisionIdentifier}, 1, 2)`);
        await tx.execute(sql`INSERT INTO sir_worker_job
        (workspace_id, revision_identifier, state, created_at, next_attempt_at, submission_digest, submitted_at, outcome_json)
        VALUES ('workspace', ${'b'.repeat(40)}, 'failed', 1, 2, 'historical-intent', 2,
          ${outcome === null ? null : JSON.stringify(outcome)}::jsonb)`);
        await tx.execute(
          sql`INSERT INTO sir_revision VALUES ('workspace', ${source.revisionIdentifier}, ${source.repositoryIdentifier})`,
        );
        await tx.execute(sql`INSERT INTO sir_snapshot
        (snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json, admission_mode, admission_receipt_digest, build_fence, created_at)
        VALUES (7, 'workspace', ${golden.snapshotId}, ${source.revisionIdentifier}, ${source.id}, ${golden.schemaVersion}, ${golden.analysisMode}, ${CanonicalIdentity.serialize(golden.ontology)}, 'production', ${PostgresSirSealVerification.receipt(golden)}, 1, 1)`);
        await new PostgresSirRows(schema).write(tx, '7', golden);
        await tx.execute(
          sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = 2 WHERE snapshot_pk = 7`,
        );
      });
      await SqliteBackupFixture.writeBackup(backup, original, legacy);
      const changeSource = (statement: string, ...parameters: SQLInputValue[]) => {
        const connection = new DatabaseSync(backup);
        try {
          if (parameters.length === 0) connection.exec(statement);
          else connection.prepare(statement).run(...parameters);
        } finally {
          connection.close();
        }
      };
      if (legacy) {
        changeSource(
          "UPDATE sir_worker_job SET submission_digest = 'legacy-intent' WHERE state = 'queued'",
        );
        await expect(SqliteCutover.import(backup, target.connectionString)).rejects.toThrow(
          /Reconcile queued legacy semantic submissions/,
        );
        changeSource("UPDATE sir_worker_job SET submission_digest = NULL WHERE state = 'queued'");
      }
      changeSource("UPDATE workspace_grant SET role = 'invalid'");
      await expect(SqliteCutover.import(backup, target.connectionString)).rejects.toMatchObject({
        cause: { code: '23514' },
      });
      expect(await target.db.select().from(user)).toEqual([]);
      expect((await target.db.execute(sql`SELECT id FROM architecture_workspace`)).rows).toEqual(
        [],
      );
      changeSource("UPDATE workspace_grant SET role = 'maintainer'");
      changeSource(
        "UPDATE sir_worker_job SET state = 'complete', snapshot_id = ?, declarations_json = ? WHERE state = 'queued'",
        golden.snapshotId,
        storedDeclarations,
      );
      const before = createHash('sha256').update(readFileSync(backup)).digest('hex');
      const result = await SqliteCutover.import(backup, target.connectionString);
      expect(result.tables.get('sir_record')).toBe(String(golden.records.length));
      expect(result.tables.get('sir_worker_job')).toBe('2');
      expect(result.sealedSnapshots).toBe(1);
      expect(createHash('sha256').update(readFileSync(backup)).digest('hex')).toBe(before);
      expect(await target.db.select().from(user)).toMatchObject([
        { id: 'existing-owner', createdAt: instant, emailVerified: true },
      ]);
      await target.db.transaction(async (tx) => {
        const privacy = await tx.execute(
          sql`SELECT published, publication_generation FROM architecture_workspace`,
        );
        expect(privacy.rows).toEqual([{ published: false, publication_generation: '1' }]);
        const jobs =
          await tx.execute(sql`SELECT state, attempt_generation, submission_digest, outcome_json
        FROM sir_worker_job ORDER BY state`);
        expect(jobs.rows).toEqual([
          {
            state: 'complete',
            attempt_generation: '1',
            submission_digest: null,
            outcome_json: null,
          },
          {
            state: 'failed',
            attempt_generation: '1',
            submission_digest: 'historical-intent',
            outcome_json: outcome,
          },
        ]);
        const completed = await tx.execute(
          sql`SELECT revision_identifier, attempt_generation, snapshot_id, declarations_json::text AS declarations_json, outcome_json FROM sir_completed_revision`,
        );
        expect(completed.rows).toEqual([
          {
            revision_identifier: source.revisionIdentifier,
            attempt_generation: '1',
            snapshot_id: golden.snapshotId,
            declarations_json: storedDeclarations,
            outcome_json: null,
          },
        ]);
        expect(
          await PostgresSirSealVerification.current(tx, 'workspace', golden.snapshotId),
        ).toBeDefined();
        // A pre-upgrade proof for normalized rows remains readable without re-stamping.
        await tx.execute(
          sql`UPDATE sir_snapshot_verification SET verifier_version = 1 WHERE snapshot_pk = 7`,
        );
        expect(
          (await PostgresSirSealVerification.current(tx, 'workspace', golden.snapshotId))
            ?.verifierVersion,
        ).toBe(1);
        const copied = await new PostgresSirRows(schema).read(tx, '7');
        expect(CanonicalIdentity.serialize(copied)).toEqual(CanonicalIdentity.serialize(golden));
        const restored = await tx.execute(
          sql`SELECT sealed_at, state FROM sir_snapshot WHERE snapshot_pk = 7`,
        );
        expect(restored.rows).toEqual([{ sealed_at: '2', state: 'sealed' }]);
        const delivery =
          await tx.execute(sql`INSERT INTO github_delivery (workspace_id, delivery_id, signal, recorded_at)
        VALUES ('workspace', 'next', '{}', 3) RETURNING sequence`);
        expect(delivery.rows).toEqual([{ sequence: '251' }]);
      });
      await expect(SqliteCutover.import(backup, target.connectionString)).rejects.toThrow(
        /Destination already has application rows/,
      );
    } finally {
      await target.close();
      await original.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
  15_000,
);
