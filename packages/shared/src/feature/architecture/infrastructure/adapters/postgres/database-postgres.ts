import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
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

/** Bounds checkout and active SQL for one database operation. */
export interface PostgresDeadline {
  readonly signal: AbortSignal;
  readonly deadlineAtMs: number;
}

/** Receives the checkout delay in milliseconds, including an interrupted checkout. */
export interface PostgresCheckoutTiming {
  milliseconds?: number;
}

/** Owns one bounded connection pool for the calling process or operator command. */
export class PostgresDatabase {
  public readonly db: NarysDatabase;
  readonly #pool: pg.Pool;

  private constructor(pool: pg.Pool) {
    this.#pool = pool;

    this.db = drizzle(pool, { schema });
    // Driver promises report query failures. A checked-out client's error event must not exit the process.
    pool.on('connect', (client) => client.on('error', () => {}));
    pool.on('error', () => process.stderr.write('An idle Narys PostgreSQL connection was lost.\n'));
  }

  public static open(connectionString: string): PostgresDatabase {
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
  public static async transaction<Result>(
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

  /** Bounds a transaction using the existing pool and rejects late checkout without issuing SQL. */
  public static async boundedTransaction<Result>(
    database: NarysDatabase,
    deadline: PostgresDeadline,
    operation: (transaction: NarysTransaction) => Promise<Result>,
    config?: PgTransactionConfig,
    checkoutTiming?: PostgresCheckoutTiming,
  ): Promise<Result> {
    const { signal } = deadline;
    signal.throwIfAborted();
    const started = checkoutTiming === undefined ? undefined : performance.now();
    let acquiredAt: number | undefined;
    try {
      const client = await PostgresDatabase.#checkout(database, signal);
      if (started !== undefined) acquiredAt = performance.now();
      let released = false;
      const abort = () => {
        if (released) return;
        released = true;
        client.release(true);
      };
      signal.addEventListener('abort', abort, { once: true });
      try {
        signal.throwIfAborted();
        return await drizzle(client, { schema }).transaction(async (transaction) => {
          signal.throwIfAborted();
          const remaining = Math.floor(deadline.deadlineAtMs - performance.now());
          if (remaining < 1)
            throw new DOMException('The database deadline expired.', 'TimeoutError');
          const milliseconds = String(remaining);
          await transaction.execute(sql`
            SELECT set_config('statement_timeout', ${milliseconds}, true),
                   set_config('transaction_timeout', ${milliseconds}, true)`);
          signal.throwIfAborted();
          const result = await operation(transaction);
          signal.throwIfAborted();
          return result;
        }, config);
      } finally {
        signal.removeEventListener('abort', abort);
        if (!released) client.release();
      }
    } finally {
      if (checkoutTiming !== undefined && started !== undefined)
        checkoutTiming.milliseconds = (acquiredAt ?? performance.now()) - started;
    }
  }

  static #checkout(database: NarysDatabase, signal: AbortSignal): Promise<pg.PoolClient> {
    return new Promise((resolve, reject) => {
      const abort = () => {
        const reason: unknown = signal.reason;
        reject(
          reason instanceof Error
            ? reason
            : new DOMException('The checkout was cancelled.', 'AbortError'),
        );
      };
      signal.addEventListener('abort', abort, { once: true });
      void database.$client.connect().then(
        (client) => {
          signal.removeEventListener('abort', abort);
          if (signal.aborted) {
            client.release();
            abort();
          } else {
            resolve(client);
          }
        },
        (error: unknown) => {
          signal.removeEventListener('abort', abort);
          reject(
            error instanceof Error ? error : new Error('The checkout failed.', { cause: error }),
          );
        },
      );
    });
  }

  /** Identifies database failures for which a fenced job can safely be recovered by its next lease. */
  public static retryable(this: void, error: unknown): boolean {
    const cause = error instanceof Error ? error.cause : undefined;
    return [error, cause].some((failure) => {
      if (failure instanceof Error && retryableDriverMessages.has(failure.message)) return true;
      if (typeof failure !== 'object' || failure === null || !('code' in failure)) return false;
      const { code } = failure;
      return typeof code === 'string' && (retryableCodes.has(code) || /^08[0-9A-Z]{3}$/.test(code));
    });
  }

  /** Checks that the operator applied this release's full migration history. */
  public async verify(): Promise<void> {
    let applied: readonly { readonly created_at: string }[];
    try {
      const history = await this.#pool.query<{ created_at: string }>(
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

  public async close(): Promise<void> {
    await this.#pool.end();
  }
}
