import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { SqliteSirRows } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-rows';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const root = new URL('../../../../docs/sir/', import.meta.url);
const golden = new SirSnapshotSchema().decode(
  readFileSync(new URL('executable/generated/bank-account.sir.json', root), 'utf8'),
);

describe('canonical SQLite SIR rows', () => {
  it('round-trips the graph, independent assertion support and source evidence and seals the payload', () => {
    const connection = new Database(':memory:');
    try {
      connection.exec('CREATE TABLE architecture_workspace(id TEXT PRIMARY KEY) STRICT');
      connection.exec(readFileSync(new URL('persistence/schema.sql', root), 'utf8'));
      connection.exec("INSERT INTO architecture_workspace(id) VALUES ('workspace')");
      const source = golden.records.find((record) => record.id === golden.sourceRevisionId);
      if (source?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
      connection
        .prepare('INSERT INTO sir_revision VALUES (?, ?, ?)')
        .run('workspace', source.revisionIdentifier, source.repositoryIdentifier);
      const db = drizzle(connection);
      const rows = new SqliteSirRows(new SirSnapshotSchema());
      db.transaction((transaction) => {
        connection
          .prepare(
            `INSERT INTO sir_snapshot(snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json, admission_mode, build_fence, created_at)
          VALUES (1, 'workspace', ?, ?, ?, ?, ?, ?, 'fixture', 1, 0)`,
          )
          .run(
            golden.snapshotId,
            source.revisionIdentifier,
            golden.sourceRevisionId,
            golden.schemaVersion,
            golden.analysisMode,
            JSON.stringify(golden.ontology),
          );
        rows.write(transaction, 1, golden);
        expect(CanonicalIdentity.serialize(rows.read(transaction, 1))).toBe(
          CanonicalIdentity.serialize(golden),
        );
        expect(rows.record(transaction, 1, source.id)).toEqual(source);
        expect(rows.record(transaction, 2, source.id)).toBeUndefined();
        connection.exec("UPDATE sir_snapshot SET state='sealed', sealed_at=1 WHERE snapshot_pk=1");
      });
      expect(() => connection.exec('DELETE FROM sir_record WHERE snapshot_pk=1')).toThrow(
        /sealed snapshot/i,
      );
    } finally {
      connection.close();
    }
  });
});
