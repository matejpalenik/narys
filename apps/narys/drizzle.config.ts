import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: [
    '../../packages/shared/src/feature/architecture/infrastructure/access/schema-auth-sqlite.ts',
    '../../packages/shared/src/feature/architecture/infrastructure/adapters/sqlite/canonical-schema-sqlite.ts',
  ],
  out: '../../packages/shared/src/feature/architecture/infrastructure/migrations/sqlite',
  strict: true,
});
