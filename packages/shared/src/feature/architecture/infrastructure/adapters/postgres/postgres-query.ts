import { sql, type SQL } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgQueryResultKind } from 'drizzle-orm/pg-core';
import type { NarysDatabase, NarysTransaction } from './database-postgres';

type QueryExecutor = Pick<NarysDatabase, 'execute'>;
type ResultRow<Row extends Record<string, unknown>> = PgQueryResultKind<
  NodePgQueryResultHKT,
  Row
>['rows'][number];

/** Runs parameterized SQL for the persistence operations outside Drizzle's schema builder. */
export class PostgresQuery {
  public static async rows<Row extends Record<string, unknown>>(
    executor: QueryExecutor,
    query: SQL,
  ): Promise<ResultRow<Row>[]> {
    return (await executor.execute<Row>(query)).rows;
  }

  public static async first<Row extends Record<string, unknown>>(
    executor: QueryExecutor,
    query: SQL,
  ): Promise<ResultRow<Row> | undefined> {
    return (await this.rows<Row>(executor, query))[0];
  }

  /** Serializes related writes at one workspace, including before its first configuration exists. */
  public static async lockWorkspace(
    transaction: NarysTransaction,
    workspaceId: string,
  ): Promise<void> {
    await transaction.execute(sql`SET LOCAL lock_timeout = '10s'`);
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(1851878521, hashtext(${workspaceId}))`,
    );
  }

  /** Inserts groups of parameterized rows below PostgreSQL's bind-parameter limit. */
  public static async insertRows(
    executor: QueryExecutor,
    insert: SQL,
    rows: readonly (readonly (number | string | null)[])[],
  ): Promise<void> {
    const batchSize = 250;
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      const values = rows.slice(offset, offset + batchSize).map(
        (row) =>
          sql`(${sql.join(
            row.map((value) => sql`${value}`),
            sql`, `,
          )})`,
      );
      await executor.execute(sql`${insert} VALUES ${sql.join(values, sql`, `)}`);
    }
  }
}
