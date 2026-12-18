import { generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { StarterSettings } from '../fixtures/starter-settings';
import { publishBrowserWorkspace, type BrowserFixture } from './publish-workspace';
import { WorkspaceAuthFixture } from './workspace-auth';
import { browserWorkspace } from './workspace-data';
import { sql } from 'drizzle-orm';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4318');
const directory = mkdtempSync(join(tmpdir(), 'narys-browser-test-'));
const fixture = await PostgresTestDatabase.create();
const { connectionString: databaseUrl } = fixture;
const fixtureVariant: BrowserFixture =
  process.argv[3] === 'work-limit'
    ? 'work-limit'
    : process.argv[3] === 'scoped'
      ? 'scoped'
      : 'default';
const scoped = fixtureVariant !== 'default';
let writerUrl = databaseUrl;
const artifactsDirectory = join(directory, 'repository-artifacts');
const auth = new WorkspaceAuthFixture({ origin, databaseUrl });
const controlPort = Number(origin.port) + 1;
const controlOrigin = `http://${origin.hostname}:${controlPort}`;
const control = createServer((request, response) => {
  const identity = /^\/sign-in\/(maintainer|viewer|outsider)$/.exec(request.url ?? '')?.[1];
  if (request.method !== 'POST' || request.headers.origin !== controlOrigin) {
    response.writeHead(404).end();
    return;
  }
  void (async () => {
    if (identity) {
      await auth.signIn(identity, response);
      return;
    }
    const route = request.url;
    if (scoped && (route === '/publish-structure' || route === '/merge-structure')) {
      const identities = await publishBrowserWorkspace(
        writerUrl,
        artifactsDirectory,
        route === '/merge-structure',
        fixtureVariant,
      );
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(identities));
      return;
    }
    if (scoped && route === '/source-held') {
      response.writeHead(existsSync(join(directory, 'source-held')) ? 204 : 409).end();
      return;
    }
    if (scoped && route === '/hold-source') {
      writeFileSync(join(directory, 'hold-source'), '');
    } else if (scoped && route === '/public-repository') {
      writeFileSync(join(directory, 'repository-is-public'), '');
    } else if (scoped && route === '/release-source') {
      rmSync(join(directory, 'hold-source'), { force: true });
    } else if (scoped && route === '/fail-source') {
      writeFileSync(join(directory, 'source-transport-failure'), '');
    } else if (scoped && route === '/remove-structure-proof') {
      await fixture.db.execute(
        sql`DELETE FROM sir_snapshot_verification WHERE workspace_id = ${browserWorkspace.id}`,
      );
    } else if (route === '/publish' || route === '/merge')
      await publishBrowserWorkspace(databaseUrl, artifactsDirectory, route === '/merge');
    else if (route === '/revoke-viewer') await auth.changeViewerAccess('none');
    else {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(204).end();
  })().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    response.writeHead(500).end();
  });
});

try {
  if (scoped) writerUrl = await fixture.scopedWriterConnection();
  await new Promise<void>((resolve, reject) => {
    control.once('error', reject);
    control.listen(controlPort, origin.hostname, resolve);
  });
  const next = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './tests/browser/workspace-boundary.ts',
      fileURLToPath(import.meta.resolve('next/dist/bin/next')),
      'start',
      '--hostname',
      origin.hostname,
      '--port',
      origin.port,
    ],
    {
      env: {
        ...process.env,
        ...StarterSettings.create(
          scoped ? await fixture.scopedReaderConnection() : databaseUrl,
          origin.origin,
        ),
        NARYS_SCOPED_STRUCTURE_READS: scoped ? 'pilot' : 'off',
        NARYS_REPOSITORY_ARTIFACTS_DIR: artifactsDirectory,
        NARYS_WORKSPACE_ID: browserWorkspace.id,
        NARYS_REPOSITORY_ID: fixtureVariant === 'scoped' ? '' : browserWorkspace.repository,
        NARYS_REPOSITORY_BRANCH: fixtureVariant === 'scoped' ? '' : 'main',
        GITHUB_APP_ID: '123',
        GITHUB_INSTALLATION_ID: '456',
        GITHUB_APP_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 })
          .privateKey.export({ type: 'pkcs8', format: 'pem' })
          .toString(),
        NARYS_BOOTSTRAP_GITHUB_IDS: '401',
        NARYS_TEST_FIXTURE_DIRECTORY: directory,
      },
      stdio: 'inherit',
    },
  );
  const stop = () => next.kill('SIGTERM');
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    process.exitCode = await new Promise<number>((resolve, reject) => {
      next.once('error', reject);
      next.once('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  }
} finally {
  control.close();
  await fixture.close();
  rmSync(directory, { recursive: true, force: true });
}
