import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';

const selections = z
  .array(
    z.strictObject({
      workspaceId: z.string().min(1),
      snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[0-9a-f]{64}$/),
      admissionReceipt: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  )
  .min(1)
  .max(1000);

const { values } = parseArgs({ options: { allowlist: { type: 'string' } } });
if (values.allowlist === undefined || !isAbsolute(values.allowlist)) {
  throw new Error('Use --allowlist with an absolute path to the trusted publication record.');
}

const url = DatabaseSettings.url(process.env.DIRECT_DATABASE_URL, 'DIRECT_DATABASE_URL');
const database = PostgresDatabase.open(url);
try {
  const raw: unknown = JSON.parse(await readFile(values.allowlist, 'utf8'));
  const candidates = selections.parse(raw);
  const verifier = new PostgresSirSealVerification(new PostgresSirRows(new SirSnapshotSchema()));
  await database.verify();
  for (const candidate of candidates) {
    const snapshotId = CanonicalIdentity.decodeSnapshotId(candidate.snapshotId);
    await PostgresDatabase.transaction(
      database.db,
      async (tx) => {
        const current = await PostgresQuery.first<{ key: string }>(
          tx,
          sql`
        SELECT snapshot_pk::text AS key
        FROM sir_snapshot WHERE workspace_id = ${candidate.workspaceId} AND snapshot_id = ${snapshotId}
          AND state = 'sealed' AND admission_mode = 'production'`,
        );
        if (current === undefined) throw new Error('The exact production seal is unavailable.');
        await verifier.verifyAndStamp(tx, {
          workspaceId: candidate.workspaceId,
          snapshotKey: current.key,
          snapshotId,
          authority: { kind: 'trusted-history', expectedReceipt: candidate.admissionReceipt },
        });
      },
      { isolationLevel: 'repeatable read' },
    );
  }
  process.stdout.write(`Verified ${candidates.length} production seals.\n`);
} catch {
  process.stderr.write(
    'Seal verification stopped. Check the trusted record and direct database access.\n',
  );
  process.exitCode = 1;
} finally {
  await database.close();
}
