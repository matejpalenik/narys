import 'server-only';

import { Environment } from '@/config/environment';
import { GitHubAuth } from '@/feature/architecture/infrastructure/access/session-better-auth';
import { appDatabase } from '@/feature/architecture/infrastructure/runtime/app-database';
let auth: ReturnType<typeof GitHubAuth.create> | undefined;

export function appAuth() {
  if (!auth) {
    const environment = Environment.parse(process.env);
    const database = appDatabase(environment.DATABASE_URL);
    auth = GitHubAuth.create({ environment, database: database.db });
  }
  return auth;
}
