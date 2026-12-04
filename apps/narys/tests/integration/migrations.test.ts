import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { z } from 'zod';
import { expect, it } from 'vitest';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';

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
      current.db.run(sql`
        INSERT INTO __drizzle_migrations (hash, created_at)
        SELECT 'future version', MAX(created_at) + 1 FROM __drizzle_migrations
      `);
      expect(() => SqliteDatabase.open(path)).toThrow('migration history is incompatible');
      current.db.run(sql`DELETE FROM __drizzle_migrations WHERE hash = 'future version'`);
      SqliteDatabase.open(path).close();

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

it.each([5, 6, 7, 8, 9, 11])(
  'retains the pin and distinct percent paths when upgrading from migration %i',
  (previousMigration) => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-inventory-upgrade-'));
    const path = join(directory, 'narys.sqlite');
    const migrations = join(directory, 'migrations');
    try {
      cpSync(
        new URL(
          '../../src/feature/architecture/infrastructure/migrations/sqlite/',
          import.meta.url,
        ),
        migrations,
        { recursive: true },
      );
      const journalPath = join(migrations, 'meta', '_journal.json');
      const journal = z
        .object({ entries: z.array(z.object({ idx: z.number() }).passthrough()) })
        .passthrough()
        .parse(JSON.parse(readFileSync(journalPath, 'utf8')));
      writeFileSync(
        journalPath,
        JSON.stringify({
          ...journal,
          entries: journal.entries.filter(({ idx }) => idx <= previousMigration),
        }),
      );
      const previous = SqliteDatabase.openForMigration(path);
      try {
        migrate(previous.db, { migrationsFolder: migrations });
        previous.db.run(sql`
        INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
          '.', 'main', ${'a'.repeat(40)}, 'owner', 1)
      `);
        previous.db.run(sql`
        INSERT INTO repository_analysis_run
          (id, workspace_id, "commit", status, phase, next_attempt_at, inventory_digest, coverage)
        VALUES ('run', 'workspace', ${'a'.repeat(40)}, 'checked', 'index', 1, ${'b'.repeat(64)}, '[]')
      `);
        if (previousMigration >= 6) {
          previous.db.run(sql`UPDATE repository_analysis_run SET index_digest = ${'f'.repeat(64)}`);
        }
        if (previousMigration === 8) {
          previous.db.run(sql`
            UPDATE repository_analysis_run
            SET coverage = '[{"project":".","status":"unresolved","reason":"missing-build-context","index":null}]'
            WHERE id = 'run'
          `);
        }
        if (previousMigration >= 8) {
          previous.db.run(sql`
            INSERT INTO architecture_workspace
              (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
               tracked_branch, initial_revision, configured_by, created_at)
            VALUES ('other-workspace', 'demo/other', 'demo', 'other', 'https://github.com/demo/other',
              '.', 'main', ${'f'.repeat(40)}, 'owner', 1),
              ('outside-workspace', 'demo/outside', 'demo', 'outside', 'https://github.com/demo/outside',
              '.', 'main', ${'e'.repeat(40)}, 'owner', 1)
          `);
          const savedCoverage =
            previousMigration === 8
              ? '[{"project":".","status":"unexamined","reason":"outside-typescript-project","index":null}]'
              : '[{"project":"apps/demo/tsconfig.shared.json","status":"checked","reason":null,"index":null}]';
          previous.db.run(sql`
            INSERT INTO repository_analysis_run
              (id, workspace_id, "commit", status, phase, next_attempt_at, inventory_digest, coverage, index_digest)
            VALUES ('unaffected', 'other-workspace', ${'f'.repeat(40)}, 'checked', 'index', 1,
              ${'c'.repeat(64)}, '[]', ${'f'.repeat(64)}),
              ('outside', 'outside-workspace', ${'e'.repeat(40)}, 'checked', 'index', 1,
              ${'d'.repeat(64)}, ${savedCoverage}, ${'f'.repeat(64)})
          `);
        }
        if (previousMigration === 11) {
          previous.db.run(sql`
            UPDATE repository_analysis_run
            SET coverage = ${JSON.stringify([{ project: '.', status: 'checked', reason: null, index: 'f'.repeat(64) }])}
            WHERE id IN ('run', 'unaffected')
          `);
          previous.db.run(sql`
            INSERT INTO repository_extraction (run_id, registry_digest, next_attempt_at, completed_at)
            VALUES ('run', ${'c'.repeat(64)}, 1, NULL), ('unaffected', ${'c'.repeat(64)}, 1, 2)
          `);
          previous.db.run(sql`
            INSERT INTO repository_extraction (run_id, registry_digest, next_attempt_at, scopes)
            VALUES ('outside', ${'c'.repeat(64)}, 1, ${JSON.stringify([
              {
                id: 'legacy-scope',
                status: 'running',
                attempt: { attemptId: 'legacy-attempt' },
                sessionId: 'legacy-provider-session',
                turnId: 'legacy-provider-turn',
              },
            ])})
          `);
        }
        const percent = previousMigration === 5 ? '%' : '%25';
        const literalPercent = previousMigration === 5 ? '%25' : '%2525';
        previous.db.run(sql`
        INSERT INTO repository_inventory_entry (id, run_id, path, parent, mode, object_id)
        VALUES ('dir', 'run', ${percent}, '', '040000', ${'c'.repeat(40)}),
          ('child', 'run', ${`${percent}/source.ts`}, ${percent}, '100644', ${'d'.repeat(40)}),
          ('file', 'run', ${literalPercent}, '', '100644', ${'e'.repeat(40)})
      `);
      } finally {
        previous.close();
      }

      SqliteMigrations.apply(path);
      const current = SqliteDatabase.open(path);
      try {
        expect(
          current.db.all(sql`SELECT id, path, parent FROM repository_inventory_entry ORDER BY id`),
        ).toEqual([
          { id: 'child', path: '%25/source.ts', parent: '%25' },
          { id: 'dir', path: '%25', parent: '' },
          { id: 'file', path: '%2525', parent: '' },
        ]);
        expect(
          current.db
            .get(sql`SELECT "commit", phase, status, inventory_digest, coverage, index_digest
        FROM repository_analysis_run WHERE id = 'run'`),
        ).toEqual({
          commit: 'a'.repeat(40),
          phase: 'index',
          status: previousMigration === 9 ? 'checked' : 'queued',
          inventory_digest: 'b'.repeat(64),
          coverage: previousMigration === 9 ? '[]' : null,
          index_digest: previousMigration === 9 ? 'f'.repeat(64) : null,
        });
        if (previousMigration >= 8) {
          expect(
            current.db.get(
              sql`SELECT status, coverage FROM repository_analysis_run WHERE id = 'unaffected'`,
            ),
          ).toMatchObject({ status: 'checked' });
          expect(
            current.db
              .get(sql`SELECT "commit", status, coverage, inventory_digest, index_digest FROM repository_analysis_run
              WHERE id = 'outside'`),
          ).toEqual({
            commit: 'e'.repeat(40),
            status: previousMigration === 11 ? 'checked' : 'queued',
            coverage:
              previousMigration === 11
                ? '[{"project":"apps/demo/tsconfig.shared.json","status":"checked","reason":null,"index":null}]'
                : null,
            inventory_digest: 'd'.repeat(64),
            index_digest: previousMigration === 11 ? 'f'.repeat(64) : null,
          });
        }
        if (previousMigration === 11) {
          expect(
            current.db.all(sql`
            SELECT run_id FROM repository_extraction WHERE completed_at IS NOT NULL ORDER BY run_id
          `),
          ).toEqual([{ run_id: 'outside' }, { run_id: 'unaffected' }]);
          expect(
            current.db.all(sql`
            SELECT completed_at FROM repository_extraction WHERE run_id = 'unaffected'
          `),
          ).toEqual([{ completed_at: 2 }]);
          expect(
            current.db.all(sql`
            SELECT run_id, json_extract(scopes, '$[0].status') AS status,
              json_extract(scopes, '$[0].sessionId') AS session_id,
              json_extract(scopes, '$[0].turnId') AS turn_id
            FROM repository_extraction WHERE run_id != 'unaffected'
          `),
          ).toEqual([
            {
              run_id: 'outside',
              status: 'unexamined',
              session_id: 'legacy-provider-session',
              turn_id: 'legacy-provider-turn',
            },
          ]);
        }
      } finally {
        current.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
