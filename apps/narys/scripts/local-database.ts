import {
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import nextEnv from '@next/env';
import Database from 'better-sqlite3';
import { SqliteMigrations } from '@narys/workspace/architecture/infrastructure/migrations/migrate-sqlite';

function replaceDatabase(databasePath: string, replacementPath?: string): void {
  const current = lstatSync(databasePath, { throwIfNoEntry: false });
  if (current && !current.isFile()) {
    throw new Error('The default database must be a regular SQLite file.');
  }
  for (const suffix of ['-journal', '-wal', '-shm']) {
    const sidecar = lstatSync(databasePath + suffix, { throwIfNoEntry: false });
    if (sidecar && (!current || !sidecar.isFile())) {
      throw new Error(`Unexpected SQLite sidecar at ${databasePath}${suffix}.`);
    }
  }
  if (!current) {
    if (replacementPath) linkSync(replacementPath, databasePath);
    else console.log('The default local database is already absent.');
    return;
  }

  const database = new Database(databasePath, { fileMustExist: true, timeout: 0 });
  try {
    // Leaving WAL checkpoints pending writes. The exclusive lock holds through the file swap.
    database.pragma('locking_mode = EXCLUSIVE');
    database.pragma('journal_mode = DELETE');
    database.exec('BEGIN EXCLUSIVE');
    if (database.pragma('journal_mode', { simple: true }) !== 'delete') {
      throw new Error(
        'Could not checkpoint the database. Stop the Narys app and worker before retrying.',
      );
    }

    const backupDirectory = mkdtempSync(join(dirname(databasePath), 'narys-backup-'));
    const backupPath = join(backupDirectory, 'narys.sqlite');
    copyFileSync(databasePath, backupPath);
    console.log(`Previous database saved at ${backupPath}`);

    if (replacementPath) renameSync(replacementPath, databasePath);
    else unlinkSync(databasePath);
  } finally {
    database.close();
  }
}

function run(): void {
  const command = process.argv[2];
  if (command !== 'drop' && command !== 'reset') throw new Error('Expected drop or reset.');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Database drop and reset are local development commands.');
  }
  nextEnv.loadEnvConfig(process.cwd(), true);

  const databasePath = resolve('.data', 'narys.sqlite');
  if (resolve(process.env.DATABASE_PATH ?? databasePath) !== databasePath) {
    throw new Error(
      'This command works with only the default local database (.data/narys.sqlite).',
    );
  }
  const dataDirectory = dirname(databasePath);
  const directory = lstatSync(dataDirectory, { throwIfNoEntry: false });
  if (directory && !directory.isDirectory()) throw new Error('Expected a local .data directory.');

  if (command === 'drop') {
    replaceDatabase(databasePath);
    return;
  }

  if (!directory) mkdirSync(dataDirectory);
  const stageDirectory = mkdtempSync(join(dataDirectory, 'narys-reset-'));
  try {
    const replacementPath = join(stageDirectory, 'narys.sqlite');
    SqliteMigrations.apply(replacementPath);
    replaceDatabase(databasePath, replacementPath);
    console.log('The default local database is empty and migrations are current.');
  } finally {
    rmSync(stageDirectory, { recursive: true, force: true });
  }
}

try {
  run();
} catch (error) {
  if (error instanceof Database.SqliteError && error.code.startsWith('SQLITE_BUSY')) {
    console.error('Stop the Narys app and worker before retrying. The database is in use.');
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exitCode = 1;
}
