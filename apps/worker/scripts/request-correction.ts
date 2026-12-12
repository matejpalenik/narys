import { parseArgs } from 'node:util';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { PostgresSirJobs } from '../src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { LocalWorkerEnvironment } from '../src/local-environment';

const { values } = parseArgs({
  options: {
    repository: { type: 'string' },
    revision: { type: 'string' },
    generation: { type: 'string' },
    snapshot: { type: 'string' },
    local: { type: 'boolean' },
  },
});
if (values.local) LocalWorkerEnvironment.load();
const { repository, revision, generation, snapshot } = values;
const expectedGeneration = Number(generation);
if (
  repository === undefined ||
  !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
  revision === undefined ||
  !/^[a-f0-9]{40}$/.test(revision) ||
  generation === undefined ||
  !/^[1-9][0-9]*$/.test(generation) ||
  !Number.isSafeInteger(expectedGeneration) ||
  snapshot === undefined ||
  !/^urn:narys:sir:snapshot:[a-f0-9]{64}$/.test(snapshot)
)
  throw new Error(
    'Use --repository owner/name --revision <commit> --generation <current generation> --snapshot <active snapshot ID>.',
  );

const workspaceId = process.env.NARYS_WORKSPACE_ID?.trim();
if (!workspaceId) throw new Error('Set NARYS_WORKSPACE_ID for the workspace to correct.');
const database = PostgresDatabase.open(DatabaseSettings.url(process.env.DATABASE_URL));
try {
  await database.verify();
  const store = new PostgresSirStore(database.db, new SirSnapshotSchema());
  const correction = await new PostgresSirJobs(database.db, store).requestCorrection(
    {
      workspaceId,
      origin: { repository, revision },
      expectedGeneration,
      expectedSnapshotId: CanonicalIdentity.decodeSnapshotId(snapshot),
    },
    Date.now(),
  );
  if (correction === undefined)
    throw new Error('The active snapshot, desired generation, or tracked frontier changed.');
  process.stdout.write(`Queued correction for generation ${correction.generation}.\n`);
} finally {
  await database.close();
}
