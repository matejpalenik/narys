import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    '../../packages/shared/src/feature/architecture/infrastructure/access/schema-auth-postgres.ts',
    '../../packages/shared/src/feature/architecture/infrastructure/adapters/postgres/canonical-schema-postgres.ts',
  ],
  out: '../../packages/shared/src/feature/architecture/infrastructure/migrations/postgresql',
  strict: true,
});
