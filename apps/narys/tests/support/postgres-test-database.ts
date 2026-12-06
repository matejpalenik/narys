import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresMigrations } from '@narys/shared/architecture/infrastructure/migrations/migrate-postgres';

/** Owns a distinct database on the explicitly configured local test cluster. */
export class PostgresTestDatabase {
  readonly connectionString: string;
  readonly database: PostgresDatabase;
  private readonly name = `narys_test_${randomUUID().replaceAll('-', '')}`;

  private constructor(
    private readonly admin: pg.Client,
    base: URL,
  ) {
    base.pathname = `/${this.name}`;
    this.connectionString = base.toString();
    this.database = PostgresDatabase.open(this.connectionString);
  }

  /** Rejects application URLs and connection overrides before any PostgreSQL command runs. */
  static localTestUrl(input: unknown): URL {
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

  static async create({ migrate = true } = {}): Promise<PostgresTestDatabase> {
    const base = this.localTestUrl(process.env.NARYS_TEST_DATABASE_URL);
    const admin = new pg.Client({
      connectionString: base.toString(),
      connectionTimeoutMillis: 5_000,
    });
    const fixture = new PostgresTestDatabase(admin, base);
    try {
      await admin.connect();
      await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(fixture.name)} TEMPLATE template0`);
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

  get db() {
    return this.database.db;
  }

  async close(): Promise<void> {
    try {
      await this.database.close();
      await this.admin.query(`DROP DATABASE ${pg.escapeIdentifier(this.name)} WITH (FORCE)`);
    } finally {
      await this.admin.end();
    }
  }
}
