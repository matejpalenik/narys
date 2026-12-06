import 'server-only';

import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

declare global {
  var narysAppDatabase: PostgresDatabase | undefined;
}

/** Shares one process-owned pool between authentication, webhooks and workspace requests. */
export function appDatabase(connectionString: string): PostgresDatabase {
  return (globalThis.narysAppDatabase ??= PostgresDatabase.open(connectionString));
}
