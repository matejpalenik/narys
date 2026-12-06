import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgTransactionConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as authSchema from '../../access/schema-auth-postgres';
import * as architectureSchema from './canonical-schema-postgres';
import migrationJournal from '../../migrations/postgresql/meta/_journal.json';
import { DatabaseSettings } from './database-settings';

const schema = { ...authSchema, ...architectureSchema };

const retryableCodes = new Set([
  '40001', // serialization failure
  '40P01', // deadlock
  '55P03', // lock timeout
  '53300', // too many connections
  '57P01',
  '57P02',
  '57P03', // server shutdown or startup
  'EAI_AGAIN',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'EPIPE',
  'ETIMEDOUT',
]);

// The pinned driver uses code-less errors for these acquisition and disconnect cases.
const retryableDriverMessages = new Set([
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
  'Connection terminated unexpectedly',
  'Client has encountered a connection error and is not queryable',
]);

/** Server-side Drizzle handle for the Narys PostgreSQL database. */
export type NarysDatabase = NodePgDatabase<typeof schema> & { readonly $client: pg.Pool };

/** The client bound to an active Narys transaction. */
export type NarysTransaction = Parameters<Parameters<NarysDatabase['transaction']>[0]>[0];

/** Owns one bounded connection pool for the calling process or operator command. */
export class PostgresDatabase {
  readonly db: NarysDatabase;

  private constructor(private readonly pool: pg.Pool) {
    this.db = drizzle(pool, { schema });
    // Driver promises report query failures. A checked-out client's error event must not exit the process.
    pool.on('connect', (client) => client.on('error', () => {}));
    pool.on('error', () => process.stderr.write('An idle Narys PostgreSQL connection was lost.\n'));
  }

  static open(connectionString: string): PostgresDatabase {
    return new PostgresDatabase(
      new pg.Pool({
        connectionString: DatabaseSettings.url(connectionString),
        max: 5,
        connectionTimeoutMillis: 10_000,
        idleTimeoutMillis: 30_000,
        allowExitOnIdle: true,
      }),
    );
  }

  /** Reserves and releases one client even when starting the transaction fails. */
  static async transaction<Result>(
    database: NarysDatabase,
    operation: (transaction: NarysTransaction) => Promise<Result>,
    config?: PgTransactionConfig,
  ): Promise<Result> {
    const client = await database.$client.connect();
    try {
      return await drizzle(client, { schema }).transaction(operation, config);
    } finally {
      client.release();
    }
  }

  /** Identifies database failures for which a fenced job can safely be recovered by its next lease. */
  static retryable(this: void, error: unknown): boolean {
    const cause = error instanceof Error ? error.cause : undefined;
    return [error, cause].some((failure) => {
      if (failure instanceof Error && retryableDriverMessages.has(failure.message)) return true;
      if (typeof failure !== 'object' || failure === null || !('code' in failure)) return false;
      const { code } = failure;
      return typeof code === 'string' && (retryableCodes.has(code) || /^08[0-9A-Z]{3}$/.test(code));
    });
  }

  /** Checks that the operator applied this release's full migration history. */
  async verify(): Promise<void> {
    let applied: readonly { readonly created_at: string }[];
    try {
      const history = await this.pool.query<{ created_at: string }>(
        'SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at',
      );
      applied = history.rows;
    } catch (error) {
      if (error instanceof pg.DatabaseError && error.code === '42P01') {
        throw new Error('Apply the Narys PostgreSQL migrations before startup.');
      }
      throw new Error('Narys could not verify the PostgreSQL connection and migration history.');
    }
    const expected = migrationJournal.entries;
    if (
      applied.length !== expected.length ||
      expected.some((entry, index) => String(entry.when) !== applied[index]?.created_at)
    ) {
      throw new Error('Narys PostgreSQL migration history is incompatible with this release.');
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
