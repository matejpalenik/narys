import 'server-only';

import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

declare global {
  var narysAppDatabase: PostgresDatabase | undefined;
}

/** Shares the pool across request composition and development module reloads. */
class AppDatabase {
  private constructor() {}

  public static open(this: void, connectionString: string): PostgresDatabase {
    return (globalThis.narysAppDatabase ??= PostgresDatabase.open(connectionString));
  }
}

export const appDatabase = AppDatabase.open;
