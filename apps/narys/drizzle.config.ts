import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: [
    './src/feature/architecture/infrastructure/access/schema-auth-sqlite.ts',
    './src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite.ts',
  ],
  out: './src/feature/architecture/infrastructure/migrations/sqlite',
  strict: true,
});
