import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '@narys/workspace/architecture/infrastructure/migrations/migrate-sqlite';
import journal from '../../../../packages/workspace/src/feature/architecture/infrastructure/migrations/sqlite/meta/_journal.json';

it('accepts only a database at the checked-in migration version', () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-sqlite-history-'));
  const path = join(directory, 'narys.sqlite');
  try {
    expect(() => SqliteDatabase.open(path)).toThrow();

    SqliteDatabase.openForMigration(path).close();
    expect(() => SqliteDatabase.open(path)).toThrow('Run the Narys SQLite migrations');

    SqliteMigrations.apply(path);
    SqliteMigrations.apply(path);
    const current = SqliteDatabase.open(path);
    try {
      expect(current.db.get(sql`SELECT count(*) AS count FROM __drizzle_migrations`)).toEqual({
        count: 3,
      });
      expect(current.db.all(sql`PRAGMA integrity_check`)).toEqual([{ integrity_check: 'ok' }]);
      expect(current.db.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
      expect(
        current.db.all(sql`
        SELECT name FROM sqlite_schema WHERE type = 'table'
        AND (name IN ('architecture_publication', 'repository_analysis_run', 'repository_extraction')
          OR name LIKE 'repository_map_%')
      `),
      ).toEqual([]);
      current.db.run(sql`
        INSERT INTO __drizzle_migrations (hash, created_at)
        SELECT 'future version', MAX(created_at) + 1 FROM __drizzle_migrations
      `);
      expect(() => SqliteDatabase.open(path)).toThrow('migration history is incompatible');
      current.db.run(sql`DELETE FROM __drizzle_migrations WHERE hash = 'future version'`);
      SqliteDatabase.open(path).close();
      current.db.run(sql`
        UPDATE __drizzle_migrations SET hash = 'incompatible migration'
        WHERE created_at = (SELECT MAX(created_at) FROM __drizzle_migrations)
      `);
      expect(() => SqliteMigrations.apply(path)).toThrow('migration history is incompatible');

      current.db.run(sql`
        DELETE FROM __drizzle_migrations
        WHERE created_at = (SELECT MAX(created_at) FROM __drizzle_migrations)
      `);
      expect(() => SqliteDatabase.open(path)).toThrow('migration history is incompatible');
    } finally {
      current.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('preserves the previous migration while submitted legacy jobs still need reconciliation', () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-source-first-cutover-'));
  const path = join(directory, 'narys.sqlite');
  const migrations = join(directory, 'previous-migrations');
  const cutoff = journal.entries.findIndex(({ tag }) => tag === '0002_canonical_job_outcome');
  if (cutoff < 1) throw new Error('Missing source-first migration');
  const previous = journal.entries.slice(0, cutoff);
  const source = fileURLToPath(
    new URL(
      '../../../../packages/workspace/src/feature/architecture/infrastructure/migrations/sqlite/',
      import.meta.url,
    ),
  );
  const receiptRevision = 'a'.repeat(40);
  const intentRevision = 'b'.repeat(40);
  const unsentRevision = 'c'.repeat(40);
  const receiptFingerprint = '1'.repeat(64);
  const intentFingerprint = '2'.repeat(64);
  const receipt = JSON.stringify({
    sessionId: 'earlier-session',
    fingerprint: receiptFingerprint,
    taskIds: ['repository'],
    generation: 1,
  });
  try {
    mkdirSync(join(migrations, 'meta'), { recursive: true });
    writeFileSync(
      join(migrations, 'meta', '_journal.json'),
      JSON.stringify({ ...journal, entries: previous }),
    );
    for (const { tag } of previous)
      copyFileSync(join(source, tag + '.sql'), join(migrations, tag + '.sql'));
    const old = SqliteDatabase.openForMigration(path);
    try {
      migrate(old.db, { migrationsFolder: migrations });
      old.db.run(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
          '.', 'main', ${receiptRevision}, 'owner', 1)`);
      old.db.run(sql`INSERT INTO sir_worker_job
        (workspace_id, revision_identifier, created_at, next_attempt_at, submission_digest,
         submitted_at, receipt_json)
        VALUES ('workspace', ${receiptRevision}, 1, 1, ${receiptFingerprint}, 1, ${receipt}),
          ('workspace', ${intentRevision}, 1, 1, ${intentFingerprint}, 1, NULL),
          ('workspace', ${unsentRevision}, 1, 1, NULL, NULL, NULL)`);

      expect(() => SqliteMigrations.apply(path)).toThrow(
        'Reconcile queued legacy semantic submissions',
      );
      expect(old.db.get(sql`SELECT count(*) AS count FROM __drizzle_migrations`)).toEqual({
        count: previous.length,
      });
      expect(
        old.db.get(
          sql`SELECT name FROM pragma_table_info('sir_worker_job') WHERE name = 'outcome_json'`,
        ),
      ).toBeUndefined();
      expect(
        old.db.get(sql`SELECT state, receipt_json AS receipt FROM sir_worker_job
          WHERE revision_identifier = ${receiptRevision}`),
      ).toEqual({ state: 'queued', receipt });

      old.db.run(sql`UPDATE sir_worker_job SET state = 'failed'
        WHERE revision_identifier = ${receiptRevision}`);
      expect(() => SqliteMigrations.apply(path)).toThrow(
        'Reconcile queued legacy semantic submissions',
      );
      expect(old.db.get(sql`SELECT count(*) AS count FROM __drizzle_migrations`)).toEqual({
        count: previous.length,
      });
      old.db.run(sql`UPDATE sir_worker_job SET state = 'failed'
        WHERE revision_identifier = ${intentRevision}`);
    } finally {
      old.close();
    }

    SqliteMigrations.apply(path);
    SqliteMigrations.apply(path);
    const current = SqliteDatabase.open(path);
    try {
      expect(
        current.db.all(sql`SELECT state, receipt_json AS receipt, submission_digest AS submission,
          outcome_json AS outcome FROM sir_worker_job ORDER BY revision_identifier`),
      ).toEqual([
        { state: 'failed', receipt, submission: receiptFingerprint, outcome: null },
        { state: 'failed', receipt: null, submission: intentFingerprint, outcome: null },
        { state: 'queued', receipt: null, submission: null, outcome: null },
      ]);
      const currentFingerprint = '3'.repeat(64);
      const currentReceipt = JSON.stringify({
        version: 'narys-semantic-findings/v1',
        sessionId: 'source-first-session',
        environmentId: 'offline',
        fingerprint: currentFingerprint,
        stageBeforeTurn: false,
      });
      current.db.run(sql`UPDATE sir_worker_job
        SET submission_digest = ${currentFingerprint}, submitted_at = 1, receipt_json = ${currentReceipt}
        WHERE revision_identifier = ${unsentRevision}`);
      SqliteMigrations.apply(path);
      expect(
        current.db.get(sql`SELECT state, receipt_json AS receipt FROM sir_worker_job
          WHERE revision_identifier = ${unsentRevision}`),
      ).toEqual({ state: 'queued', receipt: currentReceipt });
    } finally {
      current.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
