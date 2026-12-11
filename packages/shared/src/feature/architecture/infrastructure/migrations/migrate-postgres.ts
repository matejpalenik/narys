import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { PostgresDatabase } from '../adapters/postgres/database-postgres';

const migrationConfig = {
  migrationsFolder: fileURLToPath(new URL('./postgresql/', import.meta.url)),
};

/** Applies the checked-in PostgreSQL history on one direct connection during operator setup. */
export class PostgresMigrations {
  public static async apply(connectionString: string): Promise<void> {
    const database = PostgresDatabase.open(connectionString);
    try {
      const client = await database.db.$client.connect();
      try {
        // Drizzle reads the journal before opening its migration transaction.
        await client.query("SET lock_timeout = '30s'");
        await client.query('SELECT pg_advisory_lock(796784162792112201)');
        await PostgresMigrations.#requireCompatibleHistory(client);
        await migrate(drizzle(client), migrationConfig);
      } finally {
        // Destroy the dedicated connection and release its session lock, even on failure.
        client.release(true);
      }
    } finally {
      await database.close();
    }
  }

  static async #requireCompatibleHistory(client: PoolClient): Promise<void> {
    const { rows } = await client.query<{ readonly journal: string | null }>(
      "SELECT to_regclass('drizzle.__drizzle_migrations') AS journal",
    );
    if (rows[0]?.journal == null) return;
    const { rows: applied } = await client.query<{ created_at: string; hash: string }>(
      'SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY created_at',
    );
    const expected = readMigrationFiles(migrationConfig);
    if (
      applied.length > expected.length ||
      applied.some(({ created_at, hash }, index) => {
        const migration = expected[index];
        return created_at !== String(migration?.folderMillis) || hash !== migration?.hash;
      })
    ) {
      throw new Error('Narys PostgreSQL migration history is incompatible with this release.');
    }
  }
}
