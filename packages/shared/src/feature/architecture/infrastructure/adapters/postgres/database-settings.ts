import { z } from 'zod';

/** A TCP PostgreSQL URL with an explicit database name. */
export const databaseUrl = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
        url.hostname !== '' &&
        url.pathname.length > 1 &&
        url.hash === ''
      );
    } catch {
      return false;
    }
  });

/** Reads database-only settings for commands that do not need application credentials. */
export class DatabaseSettings {
  public static url(input: unknown, name = 'DATABASE_URL'): string {
    const result = databaseUrl.safeParse(input);
    if (!result.success) throw new Error(`Missing or invalid Narys database setting: ${name}`);
    return result.data;
  }

  public static migrationUrl(environment: NodeJS.ProcessEnv): string {
    return environment.DIRECT_DATABASE_URL
      ? this.url(environment.DIRECT_DATABASE_URL, 'DIRECT_DATABASE_URL')
      : this.url(environment.DATABASE_URL);
  }
}
