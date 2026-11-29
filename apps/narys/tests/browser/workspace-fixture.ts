import { SqliteWorkspaceRoles } from '../../src/feature/architecture/infrastructure/stores/workspace-role-store-sqlite';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { WorkspaceMergeFixture } from './workspace-merge-fixture';
import { StarterSettings } from '../fixtures/starter-settings';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  account,
  session,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import { repositoryAccessVerification } from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';

const workspaceId = 'flask-pilot';

interface WorkspaceFixtureOptions {
  readonly origin: URL;
  readonly directory: string;
  readonly databasePath: string;
}

/** Exercises real Better Auth callbacks and the standalone worker against isolated test data. */
export class WorkspaceFixture {
  readonly controlOrigin: string;
  readonly webEnvironment: NodeJS.ProcessEnv;

  private readonly server = createServer((request, response) => {
    void this.route(request, response).catch((error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      response.writeHead(500).end('A local walkthrough action failed. Check the test server.');
    });
  });

  constructor(private readonly options: WorkspaceFixtureOptions) {
    this.controlOrigin = `http://127.0.0.1:${Number(options.origin.port) + 1}`;
    this.webEnvironment = {
      ...process.env,
      ...StarterSettings.create(options.databasePath, options.origin.origin),
      NARYS_WORKSPACE_ID: workspaceId,
      NARYS_REPOSITORY_ID: 'pallets/flask',
      NARYS_BOOTSTRAP_GITHUB_IDS: '401,404',
      NARYS_TEST_FIXTURE_DIRECTORY: options.directory,
    };
  }

  /** Runs a test-only panel that is never bundled with the app. */
  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(Number(new URL(this.controlOrigin).port), '127.0.0.1', resolve);
    });
  }

  /** Releases the local control listener. */
  close(): void {
    this.server.close();
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = request.url;
    if (request.method === 'GET' && path === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(this.panel());
      return;
    }
    if (request.method !== 'POST' || request.headers.origin !== this.controlOrigin) {
      response.writeHead(404).end();
      return;
    }
    for (const identity of ['maintainer', 'viewer', 'outsider', 'expiring']) {
      if (path !== `/sign-in/${identity}`) continue;
      await this.signIn(identity, response);
      return;
    }
    const merges = new WorkspaceMergeFixture(workspaceId, this.options.databasePath);
    if (path === '/process') await this.processJob();
    else if (path === '/merges/queue') merges.queue();
    else if (path === '/merges/queue-unattributed') merges.queue('branch');
    else if (path === '/merges/queue-unrelated') merges.queueUnrelated();
    else if (path === '/merges/publish') await merges.publish();
    else if (path === '/claims/revoke-maintainer') this.changeAccess('revoke-maintainer');
    else if (path === '/claims/revoke' || path === '/claims/restore' || path === '/claims/expire') {
      this.changeAccess(path.slice('/claims/'.length));
    } else if (
      path === '/github/deny' ||
      path === '/github/unavailable' ||
      path === '/github/restore'
    ) {
      this.changeGitHub(path.slice('/github/'.length));
    } else {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(303, { Location: path === '/process' ? this.options.origin.origin : '/' })
      .end();
  }

  private async signIn(identity: string, response: ServerResponse): Promise<void> {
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
    if (identity === 'viewer') this.changeAccess('restore');
    response.writeHead(303, { 'Set-Cookie': cookies, Location: appOrigin }).end();
  }

  private changeAccess(action: string): void {
    const database = SqliteDatabase.open(this.options.databasePath);
    try {
      const accountId = action === 'revoke-maintainer' ? '401' : '402';
      if (action !== 'expire') {
        const result = new SqliteWorkspaceRoles(database.db).change({
          workspaceId,
          githubAccountId: accountId,
          role: action === 'restore' ? 'viewer' : 'none',
        });
        if (result !== 'saved') throw new Error(`Could not change the fixture role: ${result}.`);
        return;
      }
      const linked = database.db
        .select({ userId: account.userId })
        .from(account)
        .where(eq(account.accountId, accountId))
        .get();
      if (linked === undefined)
        throw new Error('Sign in to the fixture account before expiring access.');
      database.db
        .update(session)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(session.userId, linked.userId))
        .run();
    } finally {
      database.close();
    }
  }

  private changeGitHub(action: string): void {
    for (const state of ['denied', 'unavailable']) {
      rmSync(join(this.options.directory, `github-${state}`), { force: true });
    }
    if (action !== 'restore') {
      writeFileSync(
        join(this.options.directory, action === 'deny' ? 'github-denied' : 'github-unavailable'),
        '',
      );
      const database = SqliteDatabase.open(this.options.databasePath);
      try {
        database.db
          .update(repositoryAccessVerification)
          .set({ verifiedAt: Date.now() - 60_500 })
          .run();
      } finally {
        database.close();
      }
    }
  }

  private async processJob(): Promise<void> {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const worker = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--import',
        './tests/browser/workspace-boundary.ts',
        'scripts/worker-once.ts',
      ],
      {
        stdio: 'inherit',
        env: {
          ...this.webEnvironment,
          GITHUB_APP_ID: '123',
          GITHUB_INSTALLATION_ID: '123',
          GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
          NARYS_MODEL_PROVIDER: 'ollama',
          NARYS_MODEL_NAME: 'narys-test-model',
          OLLAMA_BASE_URL: 'http://127.0.0.1:4419',
        },
      },
    );
    await new Promise<void>((resolve, reject) => {
      worker.once('error', reject);
      worker.once('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Local worker stopped with exit code ${code}.`));
      });
    });
  }

  private panel(): string {
    const button = (label: string, action: string) =>
      `<form method="post" action="${action}"><button>${label}</button></form>`;
    return `<!doctype html><html lang="en"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Narys verification controls</title>
      <style>body{color:#161616;background:#f4f4f4;font:16px system-ui;max-width:640px;margin:64px auto;padding:24px}form{display:inline-block;margin:6px}button{padding:12px;border:1px solid #8d8d8;background:white;color:#0043ce;font:inherit;cursor:pointer}</style>
      <h1>Local Narys walkthrough</h1>
      <p>Disposable accounts and database. Flask source is pinned to the reference revision.</p>
      <p><a href="${this.options.origin.origin}">Open the Narys application</a></p>
      ${button('Sign in as maintainer', '/sign-in/maintainer')}
      ${button('Run the queued worker', '/process')}
      ${button('Sign in as viewer', '/sign-in/viewer')}
      ${button('Revoke viewer access', '/claims/revoke')}
      </html>`;
  }
}
