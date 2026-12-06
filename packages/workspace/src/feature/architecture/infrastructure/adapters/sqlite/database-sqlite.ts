import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as authSchema from '../../access/schema-auth-sqlite';
import * as architectureSchema from './canonical-schema-sqlite';
import migrationJournal from '../../migrations/sqlite/meta/_journal.json';

const schema = { ...authSchema, ...architectureSchema };

/** Server-side Drizzle database for the starter's auth schema. */
export type NarysDatabase = BetterSQLite3Database<typeof schema> & {
  readonly $client: Database.Database;
};

/** The guarded Drizzle handle available only during an open SQLite transaction. */
export type NarysTransaction = Parameters<Parameters<NarysDatabase['transaction']>[0]>[0];

/** Owns a SQLite connection and the server-side Drizzle client. */
export class SqliteDatabase {
  readonly db: NarysDatabase;

  private constructor(private readonly connection: Database.Database) {
    this.db = drizzle(connection, { schema });
  }

  /** Opens a connection to a prepared database file. */
  static open(path: string): SqliteDatabase {
    return SqliteDatabase.connect(path, true);
  }

  /** Opens an existing, migrated database for operator reads without enabling writes. */
  static openReadOnly(path: string): SqliteDatabase {
    return SqliteDatabase.connect(path, true, true);
  }

  /** Creates the storage directory and opens a database during the operator migration step. */
  static openForMigration(path: string): SqliteDatabase {
    mkdirSync(dirname(path), { recursive: true });
    return SqliteDatabase.connect(path, false);
  }

  /** Releases the owned SQLite connection. */
  close(): void {
    this.connection.close();
  }

  private static requireCurrentMigrations(connection: Database.Database): void {
    const table = connection
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = '__drizzle_migrations'",
      )
      .get();
    if (table === undefined) throw new Error('Run the Narys SQLite migrations before startup.');

    const applied = connection
      .prepare<[], { readonly created_at: number }>(
        'SELECT created_at FROM __drizzle_migrations ORDER BY created_at',
      )
      .all();
    const expected = migrationJournal.entries;
    if (
      applied.length !== expected.length ||
      expected.some((entry, index) => entry.when !== applied[index]?.created_at)
    ) {
      throw new Error('Narys SQLite migration history is incompatible with this release.');
    }
  }

  private static connect(path: string, fileMustExist: boolean, readonly = false): SqliteDatabase {
    const connection = new Database(path, { fileMustExist, readonly, timeout: 1000 });
    try {
      if (fileMustExist) SqliteDatabase.requireCurrentMigrations(connection);
      connection.pragma('foreign_keys = ON');
      connection.pragma('recursive_triggers = ON');
      if (!readonly) connection.pragma('journal_mode = WAL');
      return new SqliteDatabase(connection);
    } catch (error) {
      connection.close();
      throw error;
    }
  }
}
