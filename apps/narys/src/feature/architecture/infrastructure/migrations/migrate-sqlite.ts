import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { fileURLToPath } from 'node:url';
import { SqliteDatabase } from '../adapters/sqlite/database-sqlite';

/** Applies the checked-in Architecture feature migrations during operator setup. */
export class SqliteMigrations {
  /** Applies pending SQL and closes the migration connection on success or failure. */
  static apply(path: string): void {
    const config = { migrationsFolder: fileURLToPath(new URL('./sqlite/', import.meta.url)) };
    const database = SqliteDatabase.openForMigration(path);
    try {
      const { db } = database;
      const hasHistory = db.get(sql`
        SELECT 1 FROM sqlite_schema WHERE name = '__drizzle_migrations' AND type = 'table'
      `);
      if (hasHistory !== undefined) {
        const applied = db.all<{ created_at: number; hash: string }>(
          sql`SELECT created_at, hash FROM __drizzle_migrations ORDER BY created_at`,
        );
        const expected = readMigrationFiles(config);
        if (
          applied.length > expected.length ||
          applied.some(({ created_at, hash }, index) => {
            const migration = expected[index];
            return created_at !== migration?.folderMillis || hash !== migration.hash;
          })
        ) {
          throw new Error(
            'Narys SQLite migration history is incompatible with this release. Use a fresh database.',
          );
        }
      }
      migrate(db, config);
    } finally {
      database.close();
    }
  }
}
