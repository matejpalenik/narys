import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { fullRepositoryFixture } from '../../../../docs/design/prototypes/canvas-storybook/src/full-repository-publication-fixture';
import {
  expandableFirstMapFixture,
  firstMapFixture,
  firstMapReportedGap,
  firstMapVerificationGap,
} from '../fixtures/first-map';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import { SqliteWorkspaceRoles } from '../../src/feature/architecture/infrastructure/stores/workspace-role-store-sqlite';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { extractionDigest } from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { writeFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import {
  RepositoryAnalysis,
  type ArtifactDigest,
} from '../../src/feature/architecture/application/repository-analysis';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';
import { SqliteRepositoryAnalysisStore } from '../../src/feature/architecture/infrastructure/stores/repository-analysis-store-sqlite';
import { FLASK_JSON_REVISION } from '../fixtures/flask-json-area';
import { WorkspaceMergeFixture } from './workspace-merge-fixture';
import { StarterSettings } from '../fixtures/starter-settings';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  account,
  session,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import {
  architectureWorkspace,
  repositoryAccessVerification,
  repositoryAnalysisRun,
  repositoryCoverageEntry,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryInventoryEntry,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';

const workspaceId = 'flask-pilot';

interface WorkspaceFixtureOptions {
  readonly origin: URL;
  readonly directory: string;
  readonly databasePath: string;
  readonly repositoryOnboarding?: boolean;
  readonly repository?: string;
}

/** Exercises real Better Auth callbacks and the standalone worker against isolated test data. */
export class WorkspaceFixture {
  readonly controlOrigin: string;
  readonly webEnvironment: NodeJS.ProcessEnv;

  private pausedIndex?: { readonly release: () => void; readonly finished: Promise<void> };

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
      NARYS_REPOSITORY_ID: options.repository ?? 'pallets/flask',
      NARYS_REPOSITORY_BRANCH: options.repositoryOnboarding === true ? 'main' : '',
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
    this.pausedIndex?.release();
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
    if (path === '/repository/advance' && this.options.repositoryOnboarding)
      writeFileSync(join(this.options.directory, 'advanced-branch'), '');
    else if (this.options.repositoryOnboarding && path === '/stage-inventory')
      await this.stageInventory();
    else if (
      path === '/extract/full-repository' &&
      this.options.repository === fullRepositoryFixture.repository
    )
      this.publishFullRepository();
    else if (this.options.repositoryOnboarding && path === '/process' && this.pausedIndex) {
      this.pausedIndex.release();
      await this.pausedIndex.finished;
    } else if (
      this.options.repositoryOnboarding &&
      (path === '/process' || path === '/fail-inventory')
    )
      await this.processInventory(path === '/fail-inventory');
    else if (
      this.options.repositoryOnboarding &&
      (path === '/extract/partial' ||
        path === '/extract/expandable' ||
        path === '/extract/unavailable' ||
        path === '/extract/invalid-policy')
    )
      this.publishFirstMap(
        path === '/extract/partial' || path === '/extract/expandable',
        path === '/extract/invalid-policy',
        path === '/extract/expandable',
      );
    else if (path === '/process') await this.processJob();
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

  private publishFullRepository(): void {
    const database = SqliteDatabase.open(this.options.databasePath);
    try {
      const { startingMap: map, trackedEntries, analysis } = fullRepositoryFixture;
      if (
        database.db
          .select()
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, workspaceId))
          .get()
      )
        return;
      const maintainer = database.db
        .select()
        .from(account)
        .where(eq(account.accountId, '401'))
        .get();
      if (!maintainer) throw new Error('Sign in before publishing the local fixture.');
      const now = Date.now();
      const runId = 'full-repository-browser-fixture';
      const registry = '5'.repeat(64) as ArtifactDigest;
      const scope = {
        id: 'checked-full-repository',
        label: 'apps/narys',
        root: 'apps/narys',
        phase: AnalysisPhase.Extraction,
        status: AnalysisScopeStatus.Checked,
        index: null,
        reason: null,
        deadline: now + 60_000,
        attempt: null,
        sessionId: null,
        turnId: null,
        records: null,
      };
      database.db.transaction((tx) => {
        tx.insert(architectureWorkspace)
          .values({
            id: workspaceId,
            repositoryId: map.repositoryId,
            repositoryOwner: 'matejpalenik',
            repositoryName: 'narys',
            repositoryUrl: analysis.sourceUrl,
            selectedPath: 'apps/narys',
            trackedBranch: analysis.branch,
            initialRevision: map.commit,
            configuredBy: maintainer.userId,
            createdAt: now,
          })
          .run();
        tx.insert(workspaceGrant)
          .values({ workspaceId, userId: maintainer.userId, role: 'maintainer', createdAt: now })
          .run();
        tx.insert(repositoryAnalysisRun)
          .values({
            id: runId,
            workspaceId,
            commit: map.commit,
            phase: AnalysisPhase.Index,
            status: AnalysisScopeStatus.Checked,
            nextAttemptAt: now,
            inventoryDigest: registry,
            coverage: [],
          })
          .run();
        for (const { path, mode } of trackedEntries)
          tx.insert(repositoryInventoryEntry)
            .values({
              runId,
              path,
              mode,
              parent: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
              objectId: '4'.repeat(40),
            })
            .run();
      });
      const store = new SqliteExtractionStore(database.db);
      const lease = store.lease(now, registry, workspaceId);
      if (!lease || !store.save(lease, [scope], now))
        throw new Error('Expected the checked fixture plan.');
      const projection = store.lease(now, registry, workspaceId);
      if (!projection) throw new Error('Expected the fixture publication lease.');
      const graph = extractionDigest(JSON.stringify(map));
      const coverage = extractionDigest(JSON.stringify([scope]));
      let staged: ReturnType<SqliteExtractionStore['stageProjection']>;
      do staged = store.stageProjection({ lease: projection, map, graph, coverage });
      while (staged === 'pending');
      if (staged !== 'ready' || !store.publish(projection, [scope], map, graph, coverage))
        throw new Error('Could not seal the local Full Repository fixture.');
    } finally {
      database.close();
    }
  }

  private publishFirstMap(available: boolean, invalidPolicy: boolean, expandable = false): void {
    const database = SqliteDatabase.open(this.options.databasePath);
    try {
      if (!available || expandable) {
        database.db.update(architectureWorkspace).set({ currentRevision: null }).run();
        database.db.delete(repositoryExtraction).run();
      }
      const store = new SqliteExtractionStore(database.db);
      const digest = '5'.repeat(64) as ArtifactDigest;
      let lease = store.lease(Date.now(), digest, workspaceId);
      if (!lease) throw new Error('Expected the sealed Files fixture.');
      const fixture = (expandable ? expandableFirstMapFixture : firstMapFixture)({
        workspaceId,
        repositoryId: 'pallets/flask',
        commit: FLASK_JSON_REVISION,
      });
      const failed = fixture.scopes.find(({ reason }) => reason === 'managed-turn-failed');
      const scopes =
        invalidPolicy && failed
          ? [
              {
                ...failed,
                id: 'policy-narys',
                label: 'narys.toml',
                phase: AnalysisPhase.Index,
                reason: 'configuration-invalid',
              },
            ]
          : fixture.scopes.map((scope) =>
              !available && scope.reason === 'managed-turn-failed'
                ? { ...scope, reason: 'managed-usage-blocked' }
                : scope,
            );
      const map = available ? fixture.map : null;
      const graph = extractionDigest(JSON.stringify(map));
      const coverage = extractionDigest(JSON.stringify(scopes));
      if (map?.projectionRoot) {
        if (!store.save(lease, scopes, Date.now())) throw new Error('Expected to save the plan.');
        lease = store.lease(Date.now(), digest, workspaceId);
        if (!lease) throw new Error('Expected a lease for the fixture projection.');
        if (
          store.stageProjection({ lease, map, graph, coverage }) !== 'pending' ||
          store.stageProjection({ lease, map, graph, coverage }) !== 'ready'
        )
          throw new Error('Expected the graph fixture to fit in one staged batch.');
      }
      if (!store.publish(lease, scopes, map, graph, coverage))
        throw new Error('Failed to publish the first-map fixture.');
      if (available && !expandable && failed) {
        const runId = lease.indexed.run.runId;
        [firstMapReportedGap, firstMapVerificationGap].forEach(
          ({ id, label, phase, status, reason, path }, ordinal) => {
            database.db
              .insert(repositoryExtractionInvestigation)
              .values({
                id,
                runId,
                projectScopeId: 'checked-scope',
                ordinal,
                outcome: { ...failed, label, pathCoverage: [{ phase, status, reason, path }] },
              })
              .run();
            database.db
              .insert(repositoryCoverageEntry)
              .values({ runId, groupId: `${id}:coverage:0`, path: GitTreePath.fromText(path) })
              .run();
          },
        );
      }
    } finally {
      database.close();
    }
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

  private async stageInventory(): Promise<void> {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const finished = this.processInventory(false, () => {
      started.resolve();
      return gate.promise;
    });
    this.pausedIndex = { release: gate.resolve, finished };
    await Promise.race([started.promise, finished]);
  }

  private async processInventory(
    interrupt: boolean,
    pauseIndex?: () => Promise<void>,
  ): Promise<void> {
    const database = SqliteDatabase.open(this.options.databasePath);
    try {
      const run = new RepositoryAnalysis({
        store: new SqliteRepositoryAnalysisStore(database.db),
        source: {
          inventory: ({ source }) => {
            if (interrupt) throw new Error('Fixture inventory interruption.');
            if (source.commit !== FLASK_JSON_REVISION)
              throw new Error('Expected the accepted commit.');
            return Promise.resolve('9'.repeat(64) as ArtifactDigest);
          },
          readInventory: () =>
            Promise.resolve([
              { path: 'apps', mode: '040000', objectId: '1'.repeat(40) },
              { path: 'apps/narys', mode: '040000', objectId: '2'.repeat(40) },
              { path: 'apps/narys/package.json', mode: '100644', objectId: '3'.repeat(40) },
              { path: 'storybook', mode: '040000', objectId: 'e'.repeat(40) },
              { path: 'storybook/preview.ts', mode: '100644', objectId: 'f'.repeat(40) },
              { path: 'README.md', mode: '100644', objectId: '4'.repeat(40) },
              { path: 'legacy-%FF.txt', mode: '100644', objectId: '5'.repeat(40) },
              { path: 'legacy-%25FF.txt', mode: '100644', objectId: '6'.repeat(40) },
              { path: ' ', mode: '100644', objectId: '7'.repeat(40) },
              { path: '  ', mode: '100644', objectId: '8'.repeat(40) },
              { path: 'a b.txt', mode: '100644', objectId: '9'.repeat(40) },
              { path: 'a  b.txt', mode: '100644', objectId: 'a'.repeat(40) },
              { path: ' a b.txt', mode: '100644', objectId: 'b'.repeat(40) },
              { path: 'a b.txt ', mode: '100644', objectId: 'c'.repeat(40) },
              { path: 'a' + ' '.repeat(40) + 'b.txt', mode: '100644', objectId: 'd'.repeat(40) },
            ]),
          readFile: () => Promise.resolve(undefined),
        },
        indexer: {
          index: async () => {
            await pauseIndex?.();
            return {
              index: null,
              coverage: [
                {
                  project: 'apps/narys',
                  status: AnalysisScopeStatus.Checked,
                  reason: null,
                  index: '6'.repeat(64),
                },
                {
                  project: 'tools',
                  status: AnalysisScopeStatus.Unresolved,
                  reason: 'missing-build-context',
                  index: null,
                },
                {
                  project: 'packages/legacy',
                  status: AnalysisScopeStatus.Unexamined,
                  reason: 'outside-typescript-project',
                  index: null,
                },
                {
                  project: 'storybook',
                  status: AnalysisScopeStatus.Unexamined,
                  reason: 'excluded-by-narysignore',
                  index: null,
                },
              ],
            };
          },
        },
      });
      const outcome = await run.runDueWork({
        workspaceId,
        now: Date.now() + (interrupt ? 0 : 61_000),
        signal: new AbortController().signal,
      });
      if (outcome.kind !== 'processed') throw new Error('Fixture inventory was not queued.');
    } finally {
      database.close();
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
