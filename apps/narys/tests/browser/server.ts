import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { WorkspaceFixture } from './workspace-fixture';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4318');
const directory = mkdtempSync(join(tmpdir(), 'narys-browser-test-'));
const databasePath = join(directory, 'auth.sqlite');
const fixture = new WorkspaceFixture({
  origin,
  directory,
  databasePath,
  repositoryOnboarding: process.argv.includes('--repository-onboarding'),
  ...(process.argv.includes('--full-repository') && { repository: 'matejpalenik/narys' }),
});

try {
  SqliteMigrations.apply(databasePath);
  await fixture.listen();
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
      env: fixture.webEnvironment,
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
  fixture.close();
  rmSync(directory, { recursive: true, force: true });
}
