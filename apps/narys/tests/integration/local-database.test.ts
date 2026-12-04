import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';

const script = fileURLToPath(new URL('../../scripts/local-database.ts', import.meta.url));
let directory: string;
let databasePath: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'narys-local-database-'));
  mkdirSync(join(directory, '.data'));
  databasePath = join(directory, '.data', 'narys.sqlite');
  writeFileSync(join(directory, '.env.local'), 'DATABASE_PATH=.data/narys.sqlite\n');
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function run(command: 'drop' | 'reset', databaseOverride?: string) {
  return spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), script, command], {
    cwd: directory,
    encoding: 'utf8',
    env: { NODE_ENV: 'development', DATABASE_PATH: databaseOverride },
  });
}

function createPreviousDatabase(path = databasePath): Database.Database {
  const database = new Database(path);
  database.pragma('journal_mode = WAL');
  database.exec(
    "CREATE TABLE retained (value TEXT); INSERT INTO retained VALUES ('previous data')",
  );
  return database;
}

function expectBackup() {
  const dataDirectory = join(directory, '.data');
  const backups = readdirSync(dataDirectory).filter((name) => name.startsWith('narys-backup-'));
  expect(backups).toHaveLength(1);
  const [backupDirectory] = backups;
  if (!backupDirectory) throw new Error('Expected a database backup.');
  const backup = new Database(join(dataDirectory, backupDirectory, 'narys.sqlite'), {
    readonly: true,
  });
  try {
    expect(backup.prepare('SELECT value FROM retained').pluck().get()).toBe('previous data');
  } finally {
    backup.close();
  }
}

it('drops the default database with a readable backup and handles a repeated drop', () => {
  createPreviousDatabase().close();

  const dropped = run('drop');
  expect(dropped.status, dropped.stderr).toBe(0);
  expect(existsSync(databasePath)).toBe(false);
  expectBackup();

  const repeated = run('drop');
  expect(repeated.status, repeated.stderr).toBe(0);
  expectBackup();
});

it.each([true, false])(
  'resets to a current empty database when an old database exists: %s',
  (exists) => {
    if (exists) createPreviousDatabase().close();

    const reset = run('reset');
    expect(reset.status, reset.stderr).toBe(0);
    const database = SqliteDatabase.open(databasePath);
    try {
      expect(database.db.get(sql`SELECT COUNT(*) AS count FROM architecture_workspace`)).toEqual({
        count: 0,
      });
      expect(
        database.db.get(sql`SELECT name FROM sqlite_master WHERE name = 'retained'`),
      ).toBeUndefined();
    } finally {
      database.close();
    }
    if (exists) expectBackup();
  },
);

it.each(['drop', 'reset'] as const)(
  'refuses to %s a database still open in WAL mode',
  (command) => {
    const database = createPreviousDatabase();
    try {
      const result = run(command);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Stop the Narys app and worker');
      expect(existsSync(databasePath)).toBe(true);
      expect(database.prepare('SELECT value FROM retained').pluck().get()).toBe('previous data');
    } finally {
      database.close();
    }
  },
);

it('refuses an override or symlink to another database', () => {
  const otherDatabase = join(directory, 'other.sqlite');
  createPreviousDatabase(otherDatabase).close();
  const override = run('reset', otherDatabase);
  expect(override.status).toBe(1);
  expect(override.stderr).toContain('only the default local database');

  symlinkSync(otherDatabase, databasePath);
  const symlink = run('drop');
  expect(symlink.status).toBe(1);
  expect(symlink.stderr).toContain('regular SQLite file');
  expect(existsSync(otherDatabase)).toBe(true);
});
