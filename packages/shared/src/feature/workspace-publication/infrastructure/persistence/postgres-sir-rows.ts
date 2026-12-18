import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type {
  AssertionSupport,
  FactProvenance,
  RecordId,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirProvenance } from '@narys/semantic-model/domain/sir-provenance';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

import type { NarysTransaction } from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';

import { PostgresSirDirectory } from './postgres-sir-directory';
import { PostgresSirRecordBlocks } from './postgres-sir-record-blocks';
import type { BoundReference, PostgresSirPages } from './postgres-sir-pages';

type InsertValues = readonly (string | null)[];

type SnapshotRow = {
  readonly snapshotId: string;
  readonly sourceRevisionId: string;
  readonly schemaVersion: string;
  readonly analysisMode: string;
  readonly ontologyJson: string;
  readonly storage: number;
};

/** Stored assertion key and its normalized canonical fields. */
export type SirAssertionRow = {
  readonly key: string;
  readonly kind: string;
  readonly subjectId: string | null;
  readonly predicateIri: string | null;
  readonly objectJson: string | null;
  readonly associationId: string | null;
};

/** Stored support identity and producer for one assertion. */
export type SirSupportRow = {
  readonly assertion: string;
  readonly support: string;
  readonly runId: string;
  readonly contextId: string | null;
  readonly basis: string;
};

/** Stored link from an assertion support to its canonical source span. */
export type SirSupportEvidenceRow = {
  readonly assertion: string;
  readonly support: string;
  readonly evidenceId: string;
};

/** Stored coverage fact for a subject and analysis. */
export type SirCoverageRow = {
  readonly subjectId: string;
  readonly analysis: string;
  readonly status: string;
};

/** Stored link between a coverage entry and an exact canonical gap. */
export type SirCoverageGapRow = {
  readonly subjectId: string;
  readonly analysis: string;
  readonly gapId: string;
};

/** Maps canonical SIR onto the PostgreSQL rows owned by a single snapshot transaction. */
export class PostgresSirRows {
  public static readonly scopedDirectory = PostgresSirDirectory.lookup;
  readonly #schema: SirSnapshotSchema;

  public constructor(schema: SirSnapshotSchema) {
    this.#schema = schema;
  }

  /** Reconstructs canonical coverage fields from normalized rows in one read view. */
  public static coverage(
    entries: readonly SirCoverageRow[],
    gaps: readonly SirCoverageGapRow[],
  ): readonly unknown[] {
    const bySubject = new Map<string, string[]>();
    for (const { subjectId, analysis, gapId } of gaps) {
      this.#append(bySubject, CanonicalIdentity.tuple([subjectId, analysis]), gapId);
    }
    return entries.map((entry) => ({
      ...entry,
      gapIds: bySubject.get(CanonicalIdentity.tuple([entry.subjectId, entry.analysis])) ?? [],
    }));
  }

  /** Expand one sealed, versioned record without reading other subjects. */
  public static localFacts(
    record: SirRecord,
    runId: string,
    version: string,
  ): readonly FactProvenance[] {
    if (version !== '0.1.0-draft.4')
      throw new SirIntegrityError(record.id, 'Unknown local fact encoding');
    return SirProvenance.localFacts(record, runId);
  }

  /** Reconstructs canonical assertion support from normalized rows in one read view. */
  public static provenance(
    runs: readonly unknown[],
    assertions: readonly SirAssertionRow[],
    supports: readonly SirSupportRow[],
    evidence: readonly SirSupportEvidenceRow[],
    local: readonly unknown[] = [],
  ): object {
    const bySupport = new Map<string, string[]>();
    const byAssertion = new Map<string, unknown[]>();
    for (const { assertion, support, evidenceId } of evidence) {
      this.#append(bySupport, CanonicalIdentity.tuple([assertion, support]), evidenceId);
    }
    for (const { assertion, support, runId, contextId, basis } of supports) {
      this.#append(byAssertion, assertion, {
        runId,
        ...(contextId === null ? {} : { contextId }),
        basis,
        evidenceIds: bySupport.get(CanonicalIdentity.tuple([assertion, support])) ?? [],
      });
    }
    const associations: unknown[] = [];
    const facts: unknown[] = [...local];
    for (const assertion of assertions) {
      const support = byAssertion.get(assertion.key) ?? [];
      if (assertion.kind === 'association')
        associations.push({ associationId: assertion.associationId, supports: support });
      else if (assertion.kind === 'fact' && assertion.objectJson !== null) {
        facts.push({
          subjectId: assertion.subjectId,
          predicateIri: assertion.predicateIri,
          object: PostgresSirRows.#parse(assertion.objectJson),
          supports: support,
        });
      } else throw new SirIntegrityError(assertion.key, 'Stored assertion has an invalid shape');
    }
    return { runs, facts, associations };
  }

  /** Writes canonical contents and rebuildable indexes into an existing building snapshot. */
  public async write(
    transaction: NarysTransaction,
    key: string,
    snapshot: Snapshot,
    encoding: 'normalized' | 'local-v1' = 'normalized',
    beforeIndexes?: () => Promise<void>,
    pages?: PostgresSirPages,
  ): Promise<void> {
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_producer_run (snapshot_pk, run_id, payload)`,
      snapshot.provenance.runs.map((run) => [key, run.id, CanonicalIdentity.serialize(run)]),
    );
    const explicit = await this.#writeRecords(transaction, key, snapshot, encoding, pages);
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_association (snapshot_pk, association_id, kind, source_id, target_id)`,
      snapshot.associations.map(({ id, kind, sourceId, targetId }) => [
        key,
        id,
        kind,
        sourceId,
        targetId,
      ]),
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_context (snapshot_pk, context_id, payload)`,
      snapshot.contexts.map((context) => [key, context.id, CanonicalIdentity.serialize(context)]),
    );
    await this.#writeCoverage(transaction, key, snapshot.coverage);
    await this.#writeProvenance(transaction, key, { ...snapshot.provenance, facts: explicit });
    // Bind indexed assertions and build traversal indexes within the next lease window.
    await beforeIndexes?.();
    if (pages) {
      const remaining = await pages.write(transaction, snapshot);
      if (remaining.length)
        await this.#writeProvenance(transaction, key, {
          ...snapshot.provenance,
          facts: remaining,
          associations: [],
        });
      await transaction.execute(
        sql`UPDATE sir_index_state SET status='ready' WHERE snapshot_pk=${key}`,
      );
    } else await this.#rebuildIndexes(transaction, key, snapshot);
  }

  async #writeRecords(
    tx: NarysTransaction,
    key: string,
    snapshot: Snapshot,
    encoding: 'normalized' | 'local-v1',
    pages?: PostgresSirPages,
  ): Promise<readonly FactProvenance[]> {
    if (encoding === 'normalized') {
      for (let offset = 0; offset < snapshot.records.length; offset += 1024) {
        const batch = snapshot.records.slice(offset, offset + 1024);
        await PostgresQuery.insertRows(
          tx,
          sql`INSERT INTO sir_record (snapshot_pk, record_id, payload)`,
          batch.map((record) => [key, record.id, CanonicalIdentity.serialize(record)]),
        );
      }
      return snapshot.provenance.facts;
    }
    if (
      snapshot.schemaVersion !== '0.1.0-draft.4' ||
      snapshot.ontology.coreMappingSha256 !== mapping.pins.coreMappingSha256
    )
      throw new SirIntegrityError(key, 'Unsupported local fact mapping');
    const bySubject = new Map<RecordId, FactProvenance[]>();
    for (const fact of snapshot.provenance.facts) {
      const group = bySubject.get(fact.subjectId) ?? [];
      group.push(fact);
      bySubject.set(fact.subjectId, group);
    }
    const explicit: FactProvenance[] = [];
    const insert = sql`INSERT INTO sir_record (snapshot_pk, record_id, payload,local_fact_run_v1)`;
    for (let start = 0; start < snapshot.records.length; start += 1024) {
      const batch = snapshot.records.slice(start, start + 1024).map((record) => {
        const facts = bySubject.get(record.id) ?? [];
        bySubject.delete(record.id);
        const run = PostgresSirRows.#encode(record, facts, explicit, pages);
        return { record, run };
      });
      if (pages) await PostgresSirRecordBlocks.write(tx, pages.directory, batch);
      else
        await PostgresQuery.insertRows(
          tx,
          insert,
          batch.map(({ record, run }) => [
            key,
            record.id,
            CanonicalIdentity.serialize(record),
            run,
          ]),
        );
    }
    if (bySubject.size) throw new SirIntegrityError(key, 'Stored assertion has no subject');
    return explicit;
  }

  // Every omitted assertion must match the generated typed object AND its complete support.
  // Never infer missing facts, merge evidence, or remove inverse links from another record.
  static #encode(
    record: SirRecord,
    facts: readonly FactProvenance[],
    explicit: FactProvenance[],
    pages?: PostgresSirPages,
  ): string | null {
    const run = facts[0]?.supports[0]?.runId;
    if (run !== undefined && facts[0]?.supports[0]?.basis === 'deterministic') {
      const local = SirProvenance.localFacts(record, run);
      const expected = new Set(local.map((fact) => CanonicalIdentity.serialize(fact)));
      const remainder = facts.filter((fact) => !expected.delete(CanonicalIdentity.serialize(fact)));
      const support = local[0]?.supports;
      if (support && expected.size === 0) {
        for (const fact of remainder) if (!pages?.collect(fact, support)) explicit.push(fact);
        return run;
      }
    }
    for (const fact of facts) explicit.push(fact);
    return null;
  }

  /** Restores immutable canonical data after validating its release and stored digest. */
  public async read(transaction: NarysTransaction, key: string): Promise<ReadableSirSnapshot> {
    const header = await PostgresQuery.first<SnapshotRow>(
      transaction,
      sql`SELECT storage_version AS storage,snapshot_id AS "snapshotId", source_revision_id AS "sourceRevisionId",
      schema_version AS "schemaVersion", analysis_mode AS "analysisMode", ontology_json::text AS "ontologyJson"
      FROM sir_snapshot WHERE snapshot_pk = ${key}`,
    );
    if (header === undefined)
      throw new SirIntegrityError(String(key), 'Canonical snapshot is unavailable');
    const { ontologyJson, storage, ...identity } = header;
    if (storage !== 1 && storage !== 2)
      throw new SirIntegrityError(key, 'Unsupported snapshot storage');
    const records: SirRecord[] = [];
    const local: unknown[] = [];
    const support = new Map<string, FactProvenance['supports']>();
    // Walk the stored relation once, even before a fresh build has planner statistics.
    // The transaction owns the cursor and rolls it back on any verification failure.
    const cursor = sql.identifier('sir_read_' + randomUUID());
    await transaction.execute(sql`DECLARE ${cursor} NO SCROLL CURSOR FOR
      SELECT record_id AS id, record_json AS payload, local_fact_run_v1 AS run
      FROM sir_resolved_record WHERE snapshot_pk = ${key}`);
    for (;;) {
      const page = await PostgresQuery.rows<{ id: string; payload: string; run: string | null }>(
        transaction,
        sql`FETCH FORWARD 2048 FROM ${cursor}`,
      );
      for (const row of page) {
        const record = this.#schema.record(row.payload, header.schemaVersion);
        if (record.id !== row.id) throw new SirIntegrityError(row.id, 'Record identity mismatch');
        records.push(record);
        if (row.run !== null) {
          const generated = PostgresSirRows.localFacts(record, row.run, header.schemaVersion);
          if (storage === 2 && generated[0]) support.set(record.id, generated[0].supports);
          for (const fact of generated) local.push(fact);
        }
      }
      if (page.length < 2048) break;
    }
    await transaction.execute(sql`CLOSE ${cursor}`);
    if (storage === 2) {
      const linked = await PostgresQuery.rows<BoundReference>(
        transaction,
        sql`
        SELECT source_id AS "subjectId",predicate_iri AS "predicateIri",target_id AS "targetId"
        FROM sir_page_reference WHERE snapshot_pk=${key} AND local_fact`,
      );
      for (const row of linked) local.push(PostgresSirRows.boundFact(row, support));
    }
    const persisted = {
      ...identity,
      ontology: PostgresSirRows.#parse(ontologyJson),
      records,
      associations: await PostgresQuery.rows(
        transaction,
        sql`SELECT association_id AS id, kind, source_id AS "sourceId", target_id AS "targetId"
        FROM sir_association WHERE snapshot_pk = ${key}`,
      ),
      contexts: this.#parseRows(
        await PostgresQuery.rows<{ payload: string }>(
          transaction,
          sql`SELECT payload::text AS payload FROM sir_context WHERE snapshot_pk = ${key}`,
        ),
      ),
      coverage: await this.#readCoverage(transaction, key),
      provenance: await this.#readProvenance(transaction, key, local),
    };
    const snapshot = this.#schema.persisted(header.schemaVersion, persisted);
    const { snapshotId, ...body } = snapshot;
    if (CanonicalIdentity.snapshotId(body) !== snapshotId) {
      throw new SirIntegrityError(snapshotId, 'Stored canonical snapshot digest does not match');
    }
    return CanonicalIdentity.freeze(snapshot);
  }

  /** Resolve only marked facts for requested subjects in a verified seal with traversal pages. */
  public static scopedReferences(key: string, subjects: SQL): SQL {
    // Materialize the batch once for both the GIN lookup and the exact slot filter.
    // Inlining a large array can make the planner scan every binding for a page of results.
    // A lateral point lookup fetches one immutable payload per matching binding.
    return sql`
      WITH wanted AS MATERIALIZED (SELECT ARRAY[${subjects}]::text[] AS ids)
      SELECT b.sources[(r->>0)::int] AS "subjectId", r->>1 AS "predicateIri",
             b.targets[(r->>2)::int] AS "targetId"
      FROM wanted JOIN sir_traversal_binding b ON b.sources && wanted.ids
      CROSS JOIN LATERAL (
        SELECT p.payload->'references' AS items,
          ARRAY(SELECT slot FROM unnest(b.sources) WITH ORDINALITY AS u(id,slot)
                WHERE id=ANY(wanted.ids)) AS slots
        FROM sir_traversal_page p
        WHERE p.workspace_id=b.workspace_id AND p.digest=b.digest
        LIMIT 1
      ) page
      CROSS JOIN LATERAL json_array_elements(page.items) AS refs(r)
      WHERE b.snapshot_pk=${key}
        AND (r->>3)::boolean AND (r->>0)::int=ANY(page.slots)`;
  }

  /** Validate expanded facts with the ordinary snapshot or scoped provenance schema. */
  public static boundFact(
    row: BoundReference,
    bySubject: ReadonlyMap<string, FactProvenance['supports']>,
  ) {
    const supports = bySubject.get(row.subjectId);
    if (!supports)
      throw new SirIntegrityError(row.subjectId, 'Missing local support for bound reference');
    return {
      subjectId: row.subjectId,
      predicateIri: row.predicateIri,
      object: { kind: 'iri', value: row.targetId },
      supports,
    };
  }

  /** Queries one record in an already authorized and resolved snapshot. */
  public async record(
    transaction: NarysTransaction,
    key: string,
    id: RecordId,
  ): Promise<SirRecord | undefined> {
    const row = await PostgresQuery.first<{ payload: string; version: string }>(
      transaction,
      sql`SELECT r.record_json AS payload, s.schema_version AS version FROM sir_resolved_record r
        JOIN sir_snapshot s ON s.snapshot_pk = r.snapshot_pk
        WHERE r.snapshot_pk = ${key} AND r.record_id = ${id}`,
    );
    if (row === undefined) return undefined;
    return CanonicalIdentity.freeze(this.#schema.record(row.payload, row.version));
  }

  /** Rebuilds traversal indexes from admitted records without changing the canonical digest. */
  async #rebuildIndexes(
    transaction: NarysTransaction,
    key: string,
    snapshot: Snapshot,
  ): Promise<void> {
    await transaction.execute(sql`INSERT INTO sir_index_state (snapshot_pk, index_version, status) VALUES (${key}, '1', 'building')
      ON CONFLICT (snapshot_pk) DO UPDATE SET index_version = excluded.index_version, status = 'building'`);
    await transaction.execute(sql`DELETE FROM sir_reference_index WHERE snapshot_pk = ${key}`);
    await transaction.execute(sql`DELETE FROM sir_class_index WHERE snapshot_pk = ${key}`);
    const recordIds = new Set<string>(snapshot.records.map((record) => record.id));
    const classes: InsertValues[] = [];
    const references: InsertValues[] = [];
    const flush = async () => {
      await PostgresQuery.insertRows(
        transaction,
        sql`INSERT INTO sir_class_index (snapshot_pk, class_iri, record_id)`,
        classes,
      );
      await PostgresQuery.insertRows(
        transaction,
        sql`INSERT INTO sir_reference_index (snapshot_pk, source_id, predicate_iri, target_id)`,
        references,
      );
      classes.length = 0;
      references.length = 0;
    };
    for (const { statements } of SirRdfStatements.bySubject(snapshot)) {
      const types = statements.filter((fact) => fact.predicate === mapping.rdfType);
      for (const { subject, object } of SirRdfStatements.closure(types)) {
        if (object.kind === 'iri') classes.push([key, object.value, subject]);
      }
      for (const { subject, predicate, object } of statements) {
        if (object.kind === 'iri' && recordIds.has(object.value))
          references.push([key, subject, predicate, object.value]);
      }
      if (classes.length + references.length >= 2048) await flush();
    }
    await flush();
    await transaction.execute(
      sql`UPDATE sir_index_state SET status = 'ready' WHERE snapshot_pk = ${key}`,
    );
  }

  async #writeCoverage(
    transaction: NarysTransaction,
    key: string,
    coverage: Snapshot['coverage'],
  ): Promise<void> {
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_coverage (snapshot_pk, subject_id, analysis, status)`,
      coverage.map(({ subjectId, analysis, status }) => [key, subjectId, analysis, status]),
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_coverage_gap (snapshot_pk, subject_id, analysis, gap_id)`,
      coverage.flatMap(({ subjectId, analysis, gapIds }) =>
        gapIds.map((gap) => [key, subjectId, analysis, gap]),
      ),
    );
  }

  async #writeProvenance(
    transaction: NarysTransaction,
    key: string,
    provenance: Snapshot['provenance'],
  ): Promise<void> {
    const { facts, associations } = provenance;
    for (let offset = 0; offset < Math.max(facts.length, associations.length); offset += 1024) {
      await this.#insertProvenance(transaction, key, {
        ...provenance,
        facts: facts.slice(offset, offset + 1024),
        associations: associations.slice(offset, offset + 1024),
      });
    }
  }

  async #insertProvenance(
    transaction: NarysTransaction,
    key: string,
    provenance: Snapshot['provenance'],
  ): Promise<void> {
    const assertions: InsertValues[] = [];
    const supports: InsertValues[] = [];
    const evidence: InsertValues[] = [];
    for (const { supports: factSupports, ...fact } of provenance.facts) {
      const assertion = `fact:${CanonicalIdentity.sha256(CanonicalIdentity.serialize(fact))}`;
      assertions.push([
        key,
        assertion,
        'fact',
        fact.subjectId,
        fact.predicateIri,
        CanonicalIdentity.serialize(fact.object),
        null,
      ]);
      this.#collectSupports(key, assertion, factSupports, supports, evidence);
    }
    for (const { associationId, supports: associationSupports } of provenance.associations) {
      assertions.push([key, associationId, 'association', null, null, null, associationId]);
      this.#collectSupports(key, associationId, associationSupports, supports, evidence);
    }
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_assertion (snapshot_pk, assertion_key, kind, subject_id, predicate_iri, object_json, association_id)`,
      assertions,
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_assertion_support (snapshot_pk, assertion_key, support_key, run_id, context_id, basis)`,
      supports,
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_support_evidence (snapshot_pk, assertion_key, support_key, evidence_id)`,
      evidence,
    );
  }

  #collectSupports(
    key: string,
    assertion: string,
    supports: readonly AssertionSupport[],
    supportRows: InsertValues[],
    evidenceRows: InsertValues[],
  ): void {
    for (const { runId, contextId, basis, evidenceIds } of supports) {
      const support = CanonicalIdentity.sha256(
        CanonicalIdentity.tuple([runId, contextId ?? null, basis]),
      );
      supportRows.push([key, assertion, support, runId, contextId ?? null, basis]);
      for (const evidence of evidenceIds) evidenceRows.push([key, assertion, support, evidence]);
    }
  }

  async #readCoverage(transaction: NarysTransaction, key: string): Promise<readonly unknown[]> {
    const entries = await PostgresQuery.rows<SirCoverageRow>(
      transaction,
      sql`
      SELECT subject_id AS "subjectId", analysis, status FROM sir_coverage WHERE snapshot_pk = ${key}`,
    );
    const gaps = await PostgresQuery.rows<SirCoverageGapRow>(
      transaction,
      sql`
      SELECT subject_id AS "subjectId", analysis, gap_id AS "gapId" FROM sir_coverage_gap WHERE snapshot_pk = ${key}`,
    );
    return PostgresSirRows.coverage(entries, gaps);
  }

  async #readProvenance(
    transaction: NarysTransaction,
    key: string,
    local: readonly unknown[],
  ): Promise<object> {
    const runs = this.#parseRows(
      await PostgresQuery.rows<{ payload: string }>(
        transaction,
        sql`SELECT payload::text AS payload FROM sir_producer_run WHERE snapshot_pk = ${key}`,
      ),
    );
    const assertions = await PostgresQuery.rows<SirAssertionRow>(
      transaction,
      sql`SELECT assertion_key AS key, kind, subject_id AS "subjectId",
      predicate_iri AS "predicateIri", object_json::text AS "objectJson", association_id AS "associationId"
      FROM sir_assertion WHERE snapshot_pk = ${key}`,
    );
    const supports = await PostgresQuery.rows<SirSupportRow>(
      transaction,
      sql`
      SELECT assertion_key AS assertion, support_key AS support, run_id AS "runId", context_id AS "contextId", basis
      FROM sir_assertion_support WHERE snapshot_pk = ${key}`,
    );
    const evidence = await PostgresQuery.rows<SirSupportEvidenceRow>(
      transaction,
      sql`
      SELECT assertion_key AS assertion, support_key AS support, evidence_id AS "evidenceId"
      FROM sir_support_evidence WHERE snapshot_pk = ${key}`,
    );
    return PostgresSirRows.provenance(runs, assertions, supports, evidence, local);
  }

  #parseRows(rows: readonly { readonly payload: string }[]): readonly unknown[] {
    return rows.map(({ payload }) => PostgresSirRows.#parse(payload));
  }

  static #parse(serialized: string): unknown {
    return JSON.parse(serialized);
  }

  static #append<Value>(map: Map<string, Value[]>, key: string, value: Value): void {
    const values = map.get(key) ?? [];
    values.push(value);
    map.set(key, values);
  }
}
