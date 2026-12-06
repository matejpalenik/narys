import { linkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { SqliteSirJobs } from '../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { useLocalNarysEnvironment } from '../src/local-environment';

const { values } = parseArgs({
  options: { revision: { type: 'string' }, output: { type: 'string' }, local: { type: 'boolean' } },
});
if (values.local) useLocalNarysEnvironment();
const { revision, output } = values;
if (!revision || !/^[0-9a-f]{40}$/.test(revision) || !output || !isAbsolute(output))
  throw new Error('Use --revision <full Git commit SHA> --output <absolute path>.');

const databasePath = process.env.DATABASE_PATH?.trim();
const workspaceId = process.env.NARYS_WORKSPACE_ID?.trim();
if (!databasePath || !workspaceId)
  throw new Error('Set DATABASE_PATH and NARYS_WORKSPACE_ID for this export.');

const database = SqliteDatabase.openReadOnly(databasePath);
try {
  const store = new SqliteSirStore(database.db, new SirSnapshotSchema());
  const snapshotId = new SqliteSirJobs(database.db, store).snapshot(workspaceId, revision);
  if (!snapshotId) throw new Error('No completed extraction for this workspace and revision.');
  const snapshot = store.find(workspaceId, snapshotId);
  const origin = snapshot?.records.find((record) => record.id === snapshot.sourceRevisionId);
  if (!snapshot || origin?.kind !== 'SourceRevision' || origin.revisionIdentifier !== revision)
    throw new Error(
      'The completed extraction does not identify a sealed snapshot for this revision.',
    );

  const staging = mkdtempSync(join(dirname(output), '.narys-export-'));
  try {
    const staged = join(staging, 'snapshot.sir.json');
    writeFileSync(staged, CanonicalIdentity.jsonBytes(snapshot), { mode: 0o600, flag: 'wx' });
    linkSync(staged, output);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  process.stdout.write(
    `Exported ${snapshotId} (${snapshot.records.length} records) to ${output}\n`,
  );
} finally {
  database.close();
}
