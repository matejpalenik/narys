import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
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
      expect(current.db.get(sql`SELECT count(*) AS count FROM __drizzle_migrations`)).toEqual({
        count: 2,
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
