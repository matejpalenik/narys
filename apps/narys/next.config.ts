import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from 'next/constants';
import { Environment } from './src/config/environment';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

/** Validates settings when Next starts a server. Builds can run without credentials. */
export default async function nextConfig(phase: string): Promise<NextConfig> {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    Environment.requireDevelopmentFile(process.cwd());
  }

  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) {
    const environment = Environment.parse(process.env);
    const database = PostgresDatabase.open(environment.DATABASE_URL);
    try {
      await database.verify();
    } finally {
      await database.close();
    }
  }

  return {
    transpilePackages: ['@narys/projection', '@narys/semantic-model', '@narys/shared', '@narys/ui'],
  };
}
