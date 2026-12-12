import { linkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PostgresSirJobs } from '../src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { LocalWorkerEnvironment } from '../src/local-environment';

const { values } = parseArgs({
  options: { revision: { type: 'string' }, output: { type: 'string' }, local: { type: 'boolean' } },
});
if (values.local) LocalWorkerEnvironment.load();
const { revision, output } = values;
if (!revision || !/^[0-9a-f]{40}$/.test(revision) || !output || !isAbsolute(output))
  throw new Error('Use --revision <full Git commit SHA> --output <absolute path>.');

const databaseUrl = process.env.DATABASE_URL?.trim();
const workspaceId = process.env.NARYS_WORKSPACE_ID?.trim();
if (!databaseUrl || !workspaceId)
  throw new Error('Set DATABASE_URL and NARYS_WORKSPACE_ID for this export.');

const database = PostgresDatabase.open(databaseUrl);
try {
  await database.verify();
  const store = new PostgresSirStore(database.db, new SirSnapshotSchema());
  const snapshotId = await new PostgresSirJobs(database.db, store).snapshot(workspaceId, revision);
  if (!snapshotId) throw new Error('No completed extraction for this workspace and revision.');
  const snapshot = await store.find(workspaceId, snapshotId);
  const origin = snapshot?.records.find((record) => record.id === snapshot.sourceRevisionId);
  if (
    !snapshot ||
    origin?.kind !== RecordKinds.SourceRevision ||
    origin.revisionIdentifier !== revision
  )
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
  await database.close();
}
