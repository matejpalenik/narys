import { sql } from 'drizzle-orm';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import legacySchema from '@narys/semantic-model/snapshot.draft3.schema.json';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const golden = new SirSnapshotSchema().decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);

describe('canonical PostgreSQL SIR rows', () => {
  it.each(['current', 'historical'] as const)(
    'round-trips the %s graph without changing its seal',
    async (version) => {
      const fixture = await PostgresTestDatabase.create();
      try {
        const { db } = fixture;
        const source = golden.records.find((record) => record.id === golden.sourceRevisionId);
        if (source?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture origin');
        await db.execute(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           initial_revision, configured_by, created_at)
          VALUES ('workspace', ${source.repositoryIdentifier}, 'sample', 'repository',
            'https://github.com/sample/repository', '.', ${source.revisionIdentifier}, 'owner', 1)`);
        await db.execute(
          sql`INSERT INTO sir_revision VALUES ('workspace', ${source.revisionIdentifier}, ${source.repositoryIdentifier})`,
        );
        const schema = new SirSnapshotSchema();
        const rows = new PostgresSirRows(schema);
        const { snapshotId: current, ...body } = golden;
        const { federationSha256, coreMappingSha256, extensionRegistrySha256 } =
          legacySchema.$defs.Snapshot.properties.ontology.properties;
        const legacy = {
          ...body,
          schemaVersion: '0.1.0-draft.3',
          ontology: {
            modules: body.ontology.modules,
            federationSha256: federationSha256.const,
            coreMappingSha256: coreMappingSha256.const,
            extensionRegistrySha256: extensionRegistrySha256.const,
          },
          provenance: {
            ...body.provenance,
            runs: body.provenance.runs.map((run) => ({
              ...run,
              producerVersion: run.producerVersion.replace('0.1.0-draft.4', '0.1.0-draft.3'),
            })),
          },
        };
        const prior = { ...legacy, snapshotId: CanonicalIdentity.snapshotId(legacy) };
        const expected =
          version === 'current' ? golden : schema.persisted(prior.schemaVersion, prior);
        if (version === 'historical') {
          expect(prior.snapshotId).not.toBe(current);
          expect(() => schema.payload(expected)).toThrow();
          expect(() =>
            schema.record(
              JSON.stringify({ ...source, semanticDescription: 'new field' }),
              prior.schemaVersion,
            ),
          ).toThrow();
        }
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`INSERT INTO sir_snapshot(snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json, admission_mode, build_fence, created_at)
            VALUES (1, 'workspace', ${expected.snapshotId}, ${source.revisionIdentifier}, ${golden.sourceRevisionId},
              ${expected.schemaVersion}, ${expected.analysisMode}, ${JSON.stringify(expected.ontology)}, 'fixture', 1, 0)`);
          const encoded = JSON.stringify({
            id: 'opaque',
            kind: 'Software',
            identity: { policy: 'fixture', key: '\u0000\ud800' },
          });
          await transaction.execute(
            sql`INSERT INTO sir_record (snapshot_pk, record_id, payload) VALUES (1, 'opaque', ${encoded})`,
          );
          const payload = await transaction.execute(
            sql`SELECT payload::text AS payload FROM sir_record WHERE record_id = 'opaque'`,
          );
          expect(payload.rows).toEqual([{ payload: encoded }]);
          await transaction.execute(sql`DELETE FROM sir_record WHERE record_id = 'opaque'`);
          // Check the physical codec before loading the canonical inline fixture.
          const special =
            '\u0000\u0001\ud800\\u0000\\u005Cu' +
            'urn:narys:sir:record:' +
            'f'.repeat(64) +
            ' ' +
            'a'.repeat(40);
          const literal = {
            ...source,
            identity: { ...source.identity, key: special },
            semanticDescription: special,
          };
          const template = CanonicalIdentity.serialize(literal).replace(source.id, '\u0001');
          const digest = CanonicalIdentity.sha256('narys:record-text:v1:' + template);
          await transaction.execute(sql`
            INSERT INTO sir_record_block(workspace_id,digest,body)
            VALUES ('workspace',decode(${digest},'hex'),${template})`);
          await transaction.execute(sql`
            INSERT INTO sir_record(snapshot_pk,record_id,block_workspace_id,block_digest,record_args)
            VALUES(1,${source.id},'workspace',decode(${digest},'hex'),decode('00','hex'))`);
          const bound = await transaction.execute(sql`
            SELECT record_json AS canonical, payload::text AS indexed FROM sir_resolved_record WHERE block_digest IS NOT NULL`);
          expect(bound.rows[0]?.canonical).toBe(CanonicalIdentity.serialize(literal));
          expect(JSON.parse(String(bound.rows[0]?.indexed))).toMatchObject({
            semanticDescription: special,
          });
          await transaction.execute(sql`DELETE FROM sir_record WHERE block_digest IS NOT NULL`);
          await rows.write(transaction, '1', { ...golden, provenance: expected.provenance });
          const restored = await rows.read(transaction, '1');
          expect(CanonicalIdentity.serialize(restored)).toBe(CanonicalIdentity.serialize(expected));
          expect(Object.isFrozen(restored)).toBe(true);
          expect(Object.isFrozen(restored.records)).toBe(true);
          const origin = restored.records.find(({ id }) => id === restored.sourceRevisionId);
          if (origin?.kind !== RecordKinds.SourceRevision)
            throw new Error('Missing restored origin');
          expect(Reflect.set(origin.identity, 'key', 'altered')).toBe(false);
          expect(Object.isFrozen(restored.ontology.modules)).toBe(true);
          for (const fact of restored.provenance.facts)
            expect(Object.isFrozen(fact.supports)).toBe(true);
          const exactRecord = await rows.record(transaction, '1', source.id);
          expect(exactRecord).toEqual(source);
          expect(Object.isFrozen(exactRecord?.identity)).toBe(true);
          expect(await rows.record(transaction, '2', source.id)).toBeUndefined();
          await transaction.execute(
            sql`UPDATE sir_snapshot SET state='sealed', sealed_at=1 WHERE snapshot_pk=1`,
          );
        });
        const message: unknown = expect.stringMatching(/sealed snapshot/i);
        await expect(
          db.execute(sql`DELETE FROM sir_record WHERE snapshot_pk=1`),
        ).rejects.toMatchObject({
          cause: { message },
        });
      } finally {
        await fixture.close();
      }
    },
  );
});
