import { expect, it } from 'vitest';
import { z } from 'zod';
import { GitHubAuth } from '../../src/feature/architecture/infrastructure/access/session-better-auth';
import { verification } from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { StarterSettings } from '../fixtures/starter-settings';

it('starts GitHub OAuth and persists its verification state in the migrated PostgreSQL database', async () => {
  const fixture = await PostgresTestDatabase.create();
  const databaseUrl = fixture.connectionString;
  try {
    const environment = StarterSettings.create(databaseUrl);
    const origin = environment.BETTER_AUTH_URL;
    const database = PostgresDatabase.open(databaseUrl);
    try {
      const auth = GitHubAuth.create({ environment, database: database.db });
      const session = await auth.handler(new Request(`${origin}/api/auth/get-session`));
      expect(session.status).toBe(200);
      expect(await session.json()).toBeNull();

      const request = await auth.handler(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'github', callbackURL: '/', disableRedirect: true }),
        }),
      );

      expect(request.status).toBe(200);
      const result = z.object({ url: z.url() }).parse(await request.json());
      const redirect = new URL(result.url);
      expect(redirect.origin).toBe('https://github.com');
      expect(redirect.pathname).toBe('/login/oauth/authorize');
      expect(redirect.searchParams.get('client_id')).toBe(environment.GITHUB_CLIENT_ID);
      expect(redirect.searchParams.get('redirect_uri')).toBe(`${origin}/api/auth/callback/github`);
      expect(redirect.searchParams.get('scope') ?? '').toBe('');
      expect(redirect.searchParams.get('state')).toBeTruthy();
      expect(await database.db.select().from(verification)).toHaveLength(1);

      const unsafe = await auth.handler(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({
            provider: 'github',
            callbackURL: 'https://untrusted.example/',
          }),
        }),
      );
      expect(unsafe.status).toBe(403);
      expect(await database.db.select().from(verification)).toHaveLength(1);
    } finally {
      await database.close();
    }

    const reopened = PostgresDatabase.open(databaseUrl);
    try {
      expect(await reopened.db.select().from(verification)).toHaveLength(1);
    } finally {
      await reopened.close();
    }
  } finally {
    await fixture.close();
  }
});
