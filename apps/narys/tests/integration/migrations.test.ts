import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { PostgresMigrations } from '@narys/shared/architecture/infrastructure/migrations/migrate-postgres';
import journal from '@narys/shared/postgres-migrations/meta/_journal.json';
import { PostgresTestDatabase } from '../support/postgres-test-database';

it('requires the complete migration history and rejects a divergent journal', async () => {
  const fixture = await PostgresTestDatabase.create({ migrate: false });
  const { database, connectionString, db } = fixture;
  try {
    await expect(database.verify()).rejects.toThrow('Apply the Narys PostgreSQL migrations');
    await Promise.all([
      PostgresMigrations.apply(connectionString),
      PostgresMigrations.apply(connectionString),
    ]);
    await expect(database.verify()).resolves.toBeUndefined();
    const applied = await db.execute<{ created_at: string }>(sql`
      SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`);
    expect(applied.rows.map(({ created_at }) => created_at)).toEqual(
      journal.entries.map(({ when }) => String(when)),
    );

    const latest = journal.entries.at(-1)?.when;
    await db.execute(
      sql`UPDATE drizzle.__drizzle_migrations SET created_at = created_at + 1 WHERE created_at = ${latest}`,
    );
    await expect(database.verify()).rejects.toThrow('migration history is incompatible');
    await expect(PostgresMigrations.apply(connectionString)).rejects.toThrow(
      'migration history is incompatible',
    );
  } finally {
    await fixture.close();
  }
});

it('installs pgvector, stores vectors and orders them by distance', async () => {
  const fixture = await PostgresTestDatabase.create();
  try {
    const { rows } = await fixture.db.execute<{ extversion: string }>(sql`
      SELECT extversion FROM pg_extension WHERE extname = 'vector'`);
    expect(rows).toEqual([{ extversion: '0.8.7' }]);
    await fixture.db.transaction(async (tx) => {
      await tx.execute(
        sql`CREATE TEMP TABLE vector_probe (id integer PRIMARY KEY, embedding vector(3)) ON COMMIT DROP`,
      );
      await tx.execute(sql`INSERT INTO vector_probe VALUES (1, '[1,2,3]'), (2, '[1,2,5]')`);
      const matches = await tx.execute(sql`
        SELECT id, embedding <-> '[1,2,3]'::vector AS distance FROM vector_probe ORDER BY distance`);
      expect(matches.rows).toEqual([
        { id: 1, distance: 0 },
        { id: 2, distance: 2 },
      ]);
    });
  } finally {
    await fixture.close();
  }
});

it('rejects a test URL that could reach an application database', () => {
  for (const url of [
    'postgresql://db.example/narys_test',
    'postgresql://127.0.0.1:5432/narys',
    'postgresql://127.0.0.1:5432/narys_test?host=db.example',
  ]) {
    expect(() => PostgresTestDatabase.localTestUrl(url)).toThrow(/NARYS_TEST_DATABASE_URL/);
  }
});
