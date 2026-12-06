import type { ServerResponse } from 'node:http';
import { PostgresWorkspaceRoles } from '../../src/feature/architecture/infrastructure/stores/workspace-role-store-postgres';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { browserWorkspace } from './workspace-data';

/** Exercises the real OAuth callback and controls local test grants. */
export class WorkspaceAuthFixture {
  constructor(private readonly options: { readonly origin: URL; readonly databaseUrl: string }) {}

  async signIn(identity: string, response: ServerResponse): Promise<void> {
    const appOrigin = this.options.origin.origin;
    const identityIndex = ['maintainer', 'viewer', 'outsider', 'expiring'].indexOf(identity);
    const fixtureIp = `192.0.2.${identityIndex + 1}`;
    const start = await fetch(`${appOrigin}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: {
        Origin: appOrigin,
        'Content-Type': 'application/json',
        'X-Forwarded-For': fixtureIp,
      },
      body: JSON.stringify({ provider: 'github', callbackURL: '/' }),
      redirect: 'manual',
    });
    const result: unknown = await start.json();
    if (
      !start.ok ||
      typeof result !== 'object' ||
      result === null ||
      !('url' in result) ||
      typeof result.url !== 'string'
    ) {
      throw new Error(`Local OAuth initiation returned HTTP ${start.status}.`);
    }
    const state = new URL(result.url).searchParams.get('state');
    if (state === null) throw new Error('Local OAuth initiation did not return a state.');
    const cookie = start.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    const query = new URLSearchParams({ code: identity, state });
    const callback = await fetch(`${appOrigin}/api/auth/callback/github?${query}`, {
      headers: { Cookie: cookie, 'X-Forwarded-For': fixtureIp },
      redirect: 'manual',
    });
    const cookies = callback.headers.getSetCookie();
    if (!cookies.some((value) => /^better-auth\.session_token=.+;/i.test(value))) {
      throw new Error(`Local OAuth callback returned HTTP ${callback.status} without a session.`);
    }
    if (identity === 'viewer') await this.changeViewerAccess('viewer');
    response.writeHead(303, { 'Set-Cookie': cookies, Location: appOrigin }).end();
  }

  async changeViewerAccess(role: 'viewer' | 'none'): Promise<void> {
    const database = PostgresDatabase.open(this.options.databaseUrl);
    try {
      const result = await new PostgresWorkspaceRoles(database.db).change({
        workspaceId: browserWorkspace.id,
        githubAccountId: '402',
        role,
      });
      if (result !== 'saved') throw new Error(`Could not change the fixture role: ${result}.`);
    } finally {
      await database.close();
    }
  }
}
