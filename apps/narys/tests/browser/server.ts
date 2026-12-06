import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { StarterSettings } from '../fixtures/starter-settings';
import { publishBrowserWorkspace } from './publish-workspace';
import { WorkspaceAuthFixture } from './workspace-auth';
import { browserWorkspace } from './workspace-data';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4318');
const directory = mkdtempSync(join(tmpdir(), 'narys-browser-test-'));
const fixture = await PostgresTestDatabase.create();
const { connectionString: databaseUrl } = fixture;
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
    if (route === '/publish' || route === '/merge')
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
        ...StarterSettings.create(databaseUrl, origin.origin),
        NARYS_REPOSITORY_ARTIFACTS_DIR: artifactsDirectory,
        NARYS_WORKSPACE_ID: browserWorkspace.id,
        NARYS_REPOSITORY_ID: browserWorkspace.repository,
        NARYS_REPOSITORY_BRANCH: 'main',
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
