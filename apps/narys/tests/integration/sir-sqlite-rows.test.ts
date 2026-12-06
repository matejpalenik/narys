import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import legacySchema from '@narys/semantic-model/snapshot.draft3.schema.json';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SqliteSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/sqlite-sir-rows';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const golden = new SirSnapshotSchema().decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);

describe('canonical SQLite SIR rows', () => {
  it.each(['current', 'historical'] as const)(
    'round-trips the %s graph without changing its seal',
    (version) => {
      const connection = new Database(':memory:');
      try {
        connection.exec('CREATE TABLE architecture_workspace(id TEXT PRIMARY KEY) STRICT');
        connection.exec(
          readFileSync(
            new URL(import.meta.resolve('@narys/semantic-model/reference/persistence-schema.sql')),
            'utf8',
          ),
        );
        connection.exec("INSERT INTO architecture_workspace(id) VALUES ('workspace')");
        const source = golden.records.find((record) => record.id === golden.sourceRevisionId);
        if (source?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
        connection
          .prepare('INSERT INTO sir_revision VALUES (?, ?, ?)')
          .run('workspace', source.revisionIdentifier, source.repositoryIdentifier);
        const db = drizzle(connection);
        const schema = new SirSnapshotSchema();
        const rows = new SqliteSirRows(schema, connection);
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
        db.transaction((transaction) => {
          connection
            .prepare(
              `INSERT INTO sir_snapshot(snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json, admission_mode, build_fence, created_at)
          VALUES (1, 'workspace', ?, ?, ?, ?, ?, ?, 'fixture', 1, 0)`,
            )
            .run(
              expected.snapshotId,
              source.revisionIdentifier,
              golden.sourceRevisionId,
              expected.schemaVersion,
              expected.analysisMode,
              JSON.stringify(expected.ontology),
            );
          rows.write(transaction, 1, { ...golden, provenance: expected.provenance });
          expect(CanonicalIdentity.serialize(rows.read(transaction, 1))).toBe(
            CanonicalIdentity.serialize(expected),
          );
          expect(rows.record(transaction, 1, source.id)).toEqual(source);
          expect(rows.record(transaction, 2, source.id)).toBeUndefined();
          connection.exec(
            "UPDATE sir_snapshot SET state='sealed', sealed_at=1 WHERE snapshot_pk=1",
          );
        });
        expect(() => connection.exec('DELETE FROM sir_record WHERE snapshot_pk=1')).toThrow(
          /sealed snapshot/i,
        );
      } finally {
        connection.close();
      }
    },
  );
});
