import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { sql } from 'drizzle-orm';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import {
  type NarysDatabase,
  PostgresDatabase,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresMigrations } from '@narys/shared/architecture/infrastructure/migrations/migrate-postgres';

/** Owns a distinct database on the explicitly configured local test cluster. */
export class PostgresTestDatabase {
  public readonly connectionString: string;
  public readonly database: PostgresDatabase;
  readonly #name: string = `narys_test_${randomUUID().replaceAll('-', '')}`;
  readonly #runtimeRoles: string[] = [];
  readonly #admin: pg.Client;

  private constructor(admin: pg.Client, base: URL) {
    this.#admin = admin;

    base.pathname = `/${this.#name}`;
    this.connectionString = base.toString();
    this.database = PostgresDatabase.open(this.connectionString);
  }

  /** Rejects application URLs and connection overrides before any PostgreSQL command runs. */
  public static localTestUrl(input: unknown): URL {
    const url = new URL(DatabaseSettings.url(input, 'NARYS_TEST_DATABASE_URL'));
    if (
      !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/narys_test' ||
      url.search !== '' ||
      url.port === ''
    ) {
      throw new Error('NARYS_TEST_DATABASE_URL must name narys_test on an explicit loopback port.');
    }
    return url;
  }

  public static async create({
    migrate = true,
  }: { readonly migrate?: boolean } = {}): Promise<PostgresTestDatabase> {
    const base = this.localTestUrl(process.env.NARYS_TEST_DATABASE_URL);
    const admin = new pg.Client({
      connectionString: base.toString(),
      connectionTimeoutMillis: 5_000,
    });
    const fixture = new PostgresTestDatabase(admin, base);
    try {
      await admin.connect();
      await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(fixture.#name)} TEMPLATE template0`);
    } catch (error) {
      await admin.end();
      throw error;
    }
    try {
      if (migrate) await PostgresMigrations.apply(fixture.connectionString);
      return fixture;
    } catch (error) {
      await fixture.close();
      throw error;
    }
  }

  public get db(): NarysDatabase {
    return this.database.db;
  }

  /** Creates a distinct, unprivileged login for testing the scoped web boundary. */
  public async scopedReaderConnection(): Promise<string> {
    return await this.#runtimeConnection('reader');
  }

  /** Creates a publication login that can insert proof and read the payload epoch. */
  public async scopedWriterConnection(): Promise<string> {
    return await this.#runtimeConnection('writer');
  }

  async #runtimeConnection(kind: 'reader' | 'writer'): Promise<string> {
    const role = `narys_${kind}_${randomUUID().replaceAll('-', '')}`;
    const password = randomUUID();
    await this.#admin.query(
      `CREATE ROLE ${pg.escapeIdentifier(role)} LOGIN PASSWORD ${pg.escapeLiteral(password)}`,
    );
    this.#runtimeRoles.push(role);
    const runtime = sql.identifier(role);
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`GRANT USAGE ON SCHEMA public, drizzle TO ${runtime}`);
      await tx.execute(sql`GRANT SELECT ON drizzle.__drizzle_migrations TO ${runtime}`);
      await tx.execute(
        sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${runtime}`,
      );
      await tx.execute(sql`GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${runtime}`);
      await tx.execute(sql`
        REVOKE INSERT, UPDATE, DELETE ON sir_snapshot_verification, sir_snapshot_payload_version FROM ${runtime}`);
      if (kind === 'writer') {
        await tx.execute(sql`GRANT INSERT ON sir_snapshot_verification TO ${runtime}`);
      } else {
        await tx.execute(sql`
          REVOKE INSERT, UPDATE, DELETE ON sir_snapshot, sir_record, sir_record_block, sir_resolved_record, sir_directory_page,sir_directory_binding, sir_association, sir_context,
            sir_coverage, sir_coverage_gap, sir_assertion, sir_assertion_support,
            sir_support_evidence, sir_producer_run, sir_architecture_pair,
            sir_completed_revision, sir_reference_index, sir_class_index, sir_index_state, sir_traversal_page, sir_traversal_binding, sir_excerpt_block, sir_retained_excerpt, sir_workspace_head,
            sir_revision, sir_comparison, merge_scan, merge_integration FROM ${runtime}`);
        await tx.execute(sql`
          REVOKE INSERT, UPDATE, DELETE ON sir_worker_job FROM ${runtime}`);
        await tx.execute(sql`
          GRANT INSERT (workspace_id, revision_identifier, created_at, next_attempt_at)
          ON sir_worker_job TO ${runtime}`);
      }
    });
    const url = new URL(this.connectionString);
    url.username = role;
    url.password = password;
    return url.toString();
  }

  public async close(): Promise<void> {
    try {
      await this.database.close();
      await this.#admin.query(`DROP DATABASE ${pg.escapeIdentifier(this.#name)} WITH (FORCE)`);
      for (const role of this.#runtimeRoles) {
        await this.#admin.query(`DROP ROLE ${pg.escapeIdentifier(role)}`);
      }
    } finally {
      await this.#admin.end();
    }
  }
}
