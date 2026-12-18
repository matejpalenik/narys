import { readFileSync } from 'node:fs';
import { sql, type SQL } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { PostgresTestDatabase } from '../support/postgres-test-database';

const schema = new SirSnapshotSchema();
const golden = schema.decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);
const root = golden.records.find(({ id }) => id === golden.sourceRevisionId);
if (root?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture revision.');
const { repositoryIdentifier: repository, revisionIdentifier: revision } = root;
const rows = new PostgresSirRows(schema);

class PostgresFailure {
  private constructor() {}

  public static databaseMessage(this: void, pattern: RegExp): { cause: { message: unknown } } {
    const message: unknown = expect.stringMatching(pattern);
    return { cause: { message } };
  }
}

class SnapshotFixture {
  static identified(snapshot: Snapshot): Snapshot {
    const { snapshotId, ...body } = snapshot;
    const id = CanonicalIdentity.snapshotId(body);
    return id === snapshotId ? snapshot : { ...body, snapshotId: id };
  }

  static write(
    fixture: PostgresTestDatabase,
    workspaceId: string,
    snapshot: Snapshot,
    { seal = true, production = false, compact = false } = {},
  ): Promise<string> {
    return fixture.db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path, initial_revision, configured_by, created_at)
        VALUES (${workspaceId}, ${repository}, 'fixture', 'repository', 'https://github.com/fixture/repository', '.', ${revision}, 'owner', 1)
        ON CONFLICT DO NOTHING`);
      await tx.execute(
        sql`INSERT INTO sir_revision VALUES (${workspaceId}, ${revision}, ${repository}) ON CONFLICT DO NOTHING`,
      );
      const created = await PostgresQuery.first<{ key: string }>(
        tx,
        sql`INSERT INTO sir_snapshot
        (workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json,
          admission_mode, admission_receipt_digest, build_fence, created_at)
        VALUES (${workspaceId}, ${snapshot.snapshotId}, ${revision}, ${snapshot.sourceRevisionId}, ${snapshot.schemaVersion},
          ${snapshot.analysisMode}, ${CanonicalIdentity.serialize(snapshot.ontology)}, ${production ? 'production' : 'fixture'},
          ${production ? 'fixture-only-receipt' : null}, 1, 0) RETURNING snapshot_pk AS key`,
      );
      if (created === undefined) throw new Error('Fixture snapshot insert returned no identity.');
      await rows.write(tx, created.key, snapshot, compact ? 'local-v1' : 'normalized');
      if (seal) {
        expect(CanonicalIdentity.serialize(await rows.read(tx, created.key))).toBe(
          CanonicalIdentity.serialize(snapshot),
        );
        await tx.execute(
          sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = 1 WHERE snapshot_pk = ${created.key}`,
        );
      }
      return created.key;
    });
  }

  static read(fixture: PostgresTestDatabase, workspace: string, snapshot: Snapshot) {
    return fixture.db.transaction(
      async (tx) => {
        const selected = await PostgresQuery.first<{ key: string }>(
          tx,
          sql`SELECT snapshot_pk AS key FROM sir_snapshot
        WHERE workspace_id = ${workspace} AND snapshot_id = ${snapshot.snapshotId} AND state = 'sealed'`,
        );
        return selected === undefined ? undefined : rows.read(tx, selected.key);
      },
      { accessMode: 'read only', isolationLevel: 'repeatable read' },
    );
  }
}

describe('PostgreSQL SIR storage constraints', () => {
  let fixture: PostgresTestDatabase;
  beforeEach(async () => {
    fixture = await PostgresTestDatabase.create();
  });
  afterEach(async () => {
    await fixture.close();
  });

  it('round-trips normalized SIR and preserves the snapshot digest and row counts', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden);
    const restored = await SnapshotFixture.read(fixture, 'a', golden);
    expect(CanonicalIdentity.serialize(restored)).toBe(CanonicalIdentity.serialize(golden));
    const result = await fixture.db.execute(sql`SELECT
      (SELECT count(*)::int FROM sir_record WHERE snapshot_pk = ${key}) AS records,
      (SELECT count(*)::int FROM sir_association WHERE snapshot_pk = ${key}) AS associations,
      (SELECT count(*)::int FROM sir_assertion WHERE snapshot_pk = ${key}) AS assertions,
      (SELECT count(*)::int FROM sir_record WHERE snapshot_pk = ${key} AND kind = 'SourceSpan') AS spans`);
    expect(result.rows).toEqual([{ records: 320, associations: 14, assertions: 1974, spans: 88 }]);
    const pending = await fixture.db.execute(sql`SELECT conname FROM pg_constraint
      WHERE conrelid::regclass::text LIKE 'sir_%' AND contype = 'f' AND NOT convalidated`);
    expect(pending.rows).toEqual([]);
  });

  it('stores distinct snapshots at one revision and isolates the same digest across workspaces', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden);
    const other = await SnapshotFixture.write(fixture, 'b', golden);
    const changed = SnapshotFixture.identified({
      ...golden,
      provenance: {
        ...golden.provenance,
        runs: golden.provenance.runs.map((run) => ({
          ...run,
          producerVersion: 'storage-test-variant',
        })),
      },
    });
    const variant = await SnapshotFixture.write(fixture, 'a', changed);
    expect(new Set([key, other, variant]).size).toBe(3);
    expect(changed.snapshotId).not.toBe(golden.snapshotId);
    expect(await SnapshotFixture.read(fixture, 'b', changed)).toBeUndefined();
    expect((await SnapshotFixture.read(fixture, 'a', golden))?.snapshotId).toBe(golden.snapshotId);
    expect((await SnapshotFixture.read(fixture, 'a', changed))?.snapshotId).toBe(
      changed.snapshotId,
    );
  });

  it('preserves independent support when just one local fact has another basis', async () => {
    const [regular, mixed] = golden.records.filter(
      (record) => record.kind === RecordKinds.SourceSpan,
    );
    if (!regular || !mixed) throw Error('Missing source spans');
    const independent = golden.provenance.facts.find((fact) => fact.subjectId === mixed.id);
    if (!independent) throw Error('Missing independently supported assertion');
    const candidate = SnapshotFixture.identified({
      ...golden,
      provenance: {
        ...golden.provenance,
        facts: golden.provenance.facts.map((fact) => {
          if (fact.subjectId !== regular.id && fact.subjectId !== mixed.id) return fact;
          const direct = fact.supports.map((support) => ({
            ...support,
            basis: 'deterministic' as const,
          }));
          return {
            ...fact,
            supports: fact === independent ? [...direct, ...fact.supports] : direct,
          };
        }),
      },
    });
    const key = await SnapshotFixture.write(fixture, 'a', candidate, { compact: true });
    const result = await fixture.db.execute(sql`
      SELECT record_id, local_fact_run_v1 IS NOT NULL AS compact
      FROM sir_record WHERE snapshot_pk = ${key} AND record_id IN (${regular.id}, ${mixed.id})`);
    expect(result.rows).toEqual(
      expect.arrayContaining([
        { record_id: regular.id, compact: true },
        { record_id: mixed.id, compact: false },
      ]),
    );
    expect(CanonicalIdentity.serialize(await SnapshotFixture.read(fixture, 'a', candidate))).toBe(
      CanonicalIdentity.serialize(candidate),
    );
  });

  it('keeps context-qualified supports without duplicating an association', async () => {
    const association = golden.provenance.associations[0];
    const support = association?.supports[0];
    if (association === undefined || support === undefined)
      throw new Error('Missing fixture association support.');
    const candidate = SnapshotFixture.identified({
      ...golden,
      contexts: [
        ...golden.contexts,
        { id: 'ctx1', kind: 'domain-context', evidenceIds: support.evidenceIds },
        { id: 'ctx2', kind: 'domain-context', evidenceIds: support.evidenceIds },
      ],
      provenance: {
        ...golden.provenance,
        associations: golden.provenance.associations.map((value) =>
          value === association
            ? {
                ...value,
                supports: [
                  ...value.supports,
                  { ...support, contextId: 'ctx1' },
                  { ...support, contextId: 'ctx2' },
                ],
              }
            : value,
        ),
      },
    });
    const key = await SnapshotFixture.write(fixture, 'a', candidate);
    const result = await fixture.db.execute(sql`SELECT
      (SELECT count(*)::int FROM sir_association WHERE snapshot_pk = ${key} AND association_id = ${association.associationId}) AS associations,
      (SELECT count(*)::int FROM sir_assertion_support WHERE snapshot_pk = ${key} AND assertion_key = ${association.associationId}) AS supports`);
    expect(result.rows).toEqual([{ associations: 1, supports: association.supports.length + 2 }]);
    expect(CanonicalIdentity.serialize(await SnapshotFixture.read(fixture, 'a', candidate))).toBe(
      CanonicalIdentity.serialize(candidate),
    );
  });

  it('rejects every sealed payload mutation and allows derived indexes to be rebuilt', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden);
    for (const statement of [
      sql`INSERT INTO sir_record (snapshot_pk, record_id, payload) SELECT ${key}, 'new', payload FROM sir_record WHERE snapshot_pk = ${key} LIMIT 1`,
      sql`UPDATE sir_record SET payload = payload WHERE snapshot_pk = ${key}`,
      sql`DELETE FROM sir_record WHERE snapshot_pk = ${key}`,
      sql`TRUNCATE sir_support_evidence`,
      sql`UPDATE sir_snapshot SET state = 'building' WHERE snapshot_pk = ${key}`,
      sql`UPDATE sir_revision SET repository_identifier = 'other' WHERE workspace_id = 'a'`,
    ])
      await expect(fixture.db.execute(statement)).rejects.toMatchObject(
        PostgresFailure.databaseMessage(/immutable/i),
      );
    await expect(
      fixture.db.execute(sql`INSERT INTO sir_snapshot
      (snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode, ontology_json,
       admission_mode, build_fence, created_at)
      SELECT snapshot_pk, workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode,
        ontology_json, admission_mode, 1, 0 FROM sir_snapshot WHERE snapshot_pk = ${key}
      ON CONFLICT (snapshot_pk) DO UPDATE SET state = 'building'`),
    ).rejects.toMatchObject(PostgresFailure.databaseMessage(/sealed snapshot/i));
    await fixture.db.transaction(async (tx) => {
      await tx.execute(
        sql`CREATE TEMP TABLE saved_refs ON COMMIT DROP AS SELECT * FROM sir_reference_index WHERE snapshot_pk = ${key}`,
      );
      const removed = await tx.execute(
        sql`DELETE FROM sir_reference_index WHERE snapshot_pk = ${key}`,
      );
      const rebuilt = await tx.execute(
        sql`INSERT INTO sir_reference_index SELECT * FROM saved_refs`,
      );
      expect(removed.rowCount).toBeGreaterThan(0);
      expect(rebuilt.rowCount).toBe(removed.rowCount);
    });
    expect((await SnapshotFixture.read(fixture, 'a', golden))?.snapshotId).toBe(golden.snapshotId);
  });

  it('keeps building snapshots private and prevents fixture activation or production sealing', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden, { seal: false });
    const { db } = fixture;
    expect(await SnapshotFixture.read(fixture, 'a', golden)).toBeUndefined();
    await db.execute(
      sql`INSERT INTO sir_workspace_head (workspace_id, desired_revision_identifier, target_generation) VALUES ('a', ${revision}, 1)`,
    );
    const activation = sql`UPDATE sir_workspace_head SET active_snapshot_pk = ${key}, activated_generation = 1 WHERE workspace_id = 'a'`;
    await expect(db.execute(activation)).rejects.toMatchObject(
      PostgresFailure.databaseMessage(/eligible/),
    );
    await db.execute(
      sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = 1 WHERE snapshot_pk = ${key}`,
    );
    await expect(db.execute(activation)).rejects.toMatchObject(
      PostgresFailure.databaseMessage(/eligible/),
    );
    await expect(
      SnapshotFixture.write(fixture, 'b', golden, { production: true }),
    ).rejects.toMatchObject(PostgresFailure.databaseMessage(/fixture content/));
    expect(
      (await db.execute(sql`SELECT snapshot_pk FROM sir_snapshot WHERE workspace_id = 'b'`)).rows,
    ).toEqual([]);
  });

  it('rejects unsupported assertions, inconsistent coverage, duplicate edges and foreign endpoints', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden, { seal: false });
    await SnapshotFixture.write(fixture, 'b', golden);
    const association = golden.associations[0];
    const partial = golden.coverage.find(({ status }) => status === 'partial');
    if (association === undefined || partial === undefined)
      throw new Error('Missing integrity fixture.');
    const { db } = fixture;
    await expect(
      db.execute(
        sql`INSERT INTO sir_association VALUES (${key}, 'duplicate', ${association.kind}, ${association.sourceId}, ${association.targetId})`,
      ),
    ).rejects.toMatchObject({ cause: { code: '23505' } });
    await expect(
      db.execute(
        sql`INSERT INTO sir_association VALUES (${key}, 'missing', ${association.kind}, ${association.sourceId}, 'missing')`,
      ),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
    const seal = sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = 1 WHERE snapshot_pk = ${key}`;
    await db.execute(
      sql`DELETE FROM sir_coverage_gap WHERE snapshot_pk = ${key} AND subject_id = ${partial.subjectId} AND analysis = ${partial.analysis}`,
    );
    await expect(db.execute(seal)).rejects.toMatchObject(
      PostgresFailure.databaseMessage(/coverage/),
    );
    await PostgresQuery.insertRows(
      db,
      sql`INSERT INTO sir_coverage_gap (snapshot_pk, subject_id, analysis, gap_id)`,
      partial.gapIds.map((gap) => [key, partial.subjectId, partial.analysis, gap]),
    );
    await db.execute(
      sql`DELETE FROM sir_support_evidence WHERE snapshot_pk = ${key} AND assertion_key = ${association.id}`,
    );
    await db.execute(
      sql`DELETE FROM sir_assertion_support WHERE snapshot_pk = ${key} AND assertion_key = ${association.id}`,
    );
    await expect(db.execute(seal)).rejects.toMatchObject(
      PostgresFailure.databaseMessage(/without support/),
    );
    await db.execute(
      sql`DELETE FROM sir_assertion WHERE snapshot_pk = ${key} AND association_id = ${association.id}`,
    );
    await expect(db.execute(seal)).rejects.toMatchObject(
      PostgresFailure.databaseMessage(/association without provenance/),
    );
    const rootRecord = golden.records.find(({ id }) => id === golden.sourceRevisionId);
    const other = golden.records.find(({ kind }) => kind === RecordKinds.Callable);
    if (rootRecord === undefined || other === undefined)
      throw new Error('Missing cross-snapshot fixture.');
    const minimal = SnapshotFixture.identified({
      ...golden,
      records: [rootRecord],
      associations: [],
      contexts: [],
      coverage: [],
      provenance: { runs: [], facts: [], associations: [] },
    });
    const second = await SnapshotFixture.write(fixture, 'a', minimal, { seal: false });
    await expect(
      db.execute(
        sql`INSERT INTO sir_association VALUES (${second}, 'other', 'DependsOn', ${rootRecord.id}, ${other.id})`,
      ),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
  });

  it('rejects a stale materialization epoch and fence before a fresh seal', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden, { seal: false });
    const { db } = fixture;
    await db.execute(
      sql`UPDATE sir_snapshot SET build_fence = 2, write_epoch = 1 WHERE snapshot_pk = ${key}`,
    );
    const update = (
      fence: number,
      epoch: number,
    ) => sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = 1
      WHERE snapshot_pk = ${key} AND state = 'building' AND build_fence = ${fence} AND write_epoch = ${epoch}`;
    expect((await db.execute(update(1, 0))).rowCount).toBe(0);
    expect(await SnapshotFixture.read(fixture, 'a', golden)).toBeUndefined();
    await expect(
      db.execute(sql`UPDATE sir_snapshot SET write_epoch = 0 WHERE snapshot_pk = ${key}`),
    ).rejects.toMatchObject(PostgresFailure.databaseMessage(/monotonic/));
    expect((await db.execute(update(2, 1))).rowCount).toBe(1);
    expect((await SnapshotFixture.read(fixture, 'a', golden))?.snapshotId).toBe(golden.snapshotId);
  });

  it('can use the intended access paths for containment, flow, evidence and reference lookups', async () => {
    const key = await SnapshotFixture.write(fixture, 'a', golden);
    const loop = golden.records.find(({ kind }) => kind === RecordKinds.Loop);
    const flow = golden.records.find(({ kind }) => kind === RecordKinds.ControlFlowTransition);
    const span = golden.records.find(({ kind }) => kind === RecordKinds.SourceSpan);
    if (
      loop?.kind !== RecordKinds.Loop ||
      flow?.kind !== RecordKinds.ControlFlowTransition ||
      span?.kind !== RecordKinds.SourceSpan
    )
      throw new Error('Missing index fixture.');
    const queries: readonly [SQL, string][] = [
      [
        sql`SELECT record_id FROM sir_record WHERE snapshot_pk = ${key} AND parent_id = ${loop.id} ORDER BY source_order, record_id`,
        'sir_record_parent_idx',
      ],
      [
        sql`SELECT record_id FROM sir_record WHERE snapshot_pk = ${key} AND flow_source_id = ${flow.sourceId}`,
        'sir_record_flow_source_idx',
      ],
      [
        sql`SELECT record_id FROM sir_record WHERE snapshot_pk = ${key} AND evidence_origin_id = ${span.revisionId} AND evidence_origin_id IS NOT NULL AND narys_sha256_text(evidence_path) = narys_sha256_text(${span.path}) ORDER BY evidence_start_byte`,
        'sir_record_span_idx',
      ],
      [
        sql`SELECT source_id FROM sir_reference_index WHERE snapshot_pk = ${key} AND target_id = ${loop.id} AND predicate_iri = 'example'`,
        'sir_reference_in_idx',
      ],
      [
        sql`SELECT target_id FROM sir_association WHERE snapshot_pk = ${key} AND source_id = ${loop.id} AND kind = 'StructuralPart'`,
        'sir_association_out_idx',
      ],
    ];
    await fixture.db.transaction(async (tx) => {
      // A tiny fixture can favor sequential scans. Verify each index supports its query, not a latency claim.
      await tx.execute(sql`SET LOCAL enable_seqscan = off`);
      for (const [query, index] of queries) {
        const plan = await tx.execute<{ 'QUERY PLAN': string }>(sql`EXPLAIN ${query}`);
        expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(index);
      }
    });
  });
});
