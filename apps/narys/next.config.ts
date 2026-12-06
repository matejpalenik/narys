import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from 'next/constants';
import { Environment } from './src/config/environment';
import { SqliteDatabase } from '@narys/shared/architecture/infrastructure/adapters/sqlite/database-sqlite';

/** Validates settings when Next starts a server. Builds can run without credentials. */
export default function nextConfig(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    Environment.requireDevelopmentFile(process.cwd());
  }

  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) {
    const environment = Environment.parse(process.env);
    SqliteDatabase.open(environment.DATABASE_PATH).close();
  }

  return {
    transpilePackages: ['@narys/projection', '@narys/semantic-model', '@narys/shared', '@narys/ui'],
  };
}
