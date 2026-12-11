import nextEnv from '@next/env';
import pg from 'pg';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { PostgresMigrations } from '@narys/shared/architecture/infrastructure/migrations/migrate-postgres';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');
const url = DatabaseSettings.migrationUrl(process.env);
try {
  await PostgresMigrations.apply(url);
  process.stdout.write('Narys PostgreSQL migrations are current.\n');
} catch (error) {
  const cause = error instanceof Error ? error.cause : undefined;
  const databaseError = cause instanceof pg.DatabaseError ? cause : error;
  const code =
    databaseError instanceof pg.DatabaseError ? ` PostgreSQL error ${databaseError.code}.` : '';
  process.stderr.write(`Narys could not apply the PostgreSQL migrations.${code}\n`);
  process.exitCode = 1;
}
