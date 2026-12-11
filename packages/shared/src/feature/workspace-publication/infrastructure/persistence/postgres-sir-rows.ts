import { sql } from 'drizzle-orm';
import type { AssertionSupport, RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

import type { NarysTransaction } from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';

type InsertValues = readonly (string | null)[];

type SnapshotRow = {
  readonly snapshotId: string;
  readonly sourceRevisionId: string;
  readonly schemaVersion: string;
  readonly analysisMode: string;
  readonly ontologyJson: string;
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

  /** Reconstructs canonical assertion support from normalized rows in one read view. */
  public static provenance(
    runs: readonly unknown[],
    assertions: readonly SirAssertionRow[],
    supports: readonly SirSupportRow[],
    evidence: readonly SirSupportEvidenceRow[],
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
    const facts: unknown[] = [];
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
  ): Promise<void> {
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_record (snapshot_pk, record_id, payload)`,
      snapshot.records.map((record) => [key, record.id, CanonicalIdentity.serialize(record)]),
    );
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
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_producer_run (snapshot_pk, run_id, payload)`,
      snapshot.provenance.runs.map((run) => [key, run.id, CanonicalIdentity.serialize(run)]),
    );
    await this.#writeCoverage(transaction, key, snapshot.coverage);
    await this.#writeProvenance(transaction, key, snapshot.provenance);
    await this.#rebuildIndexes(transaction, key, snapshot);
  }

  /** Restores immutable canonical data after validating its release and stored digest. */
  public async read(transaction: NarysTransaction, key: string): Promise<ReadableSirSnapshot> {
    const header = await PostgresQuery.first<SnapshotRow>(
      transaction,
      sql`SELECT snapshot_id AS "snapshotId", source_revision_id AS "sourceRevisionId",
      schema_version AS "schemaVersion", analysis_mode AS "analysisMode", ontology_json::text AS "ontologyJson"
      FROM sir_snapshot WHERE snapshot_pk = ${key}`,
    );
    if (header === undefined)
      throw new SirIntegrityError(String(key), 'Canonical snapshot is unavailable');
    const { ontologyJson, ...identity } = header;
    const persisted = {
      ...identity,
      ontology: PostgresSirRows.#parse(ontologyJson),
      records: this.#parseRows(
        await PostgresQuery.rows<{ payload: string }>(
          transaction,
          sql`SELECT payload::text AS payload FROM sir_record WHERE snapshot_pk = ${key}`,
        ),
      ),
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
      provenance: await this.#readProvenance(transaction, key),
    };
    const snapshot = this.#schema.persisted(header.schemaVersion, persisted);
    const { snapshotId, ...body } = snapshot;
    if (CanonicalIdentity.snapshotId(body) !== snapshotId) {
      throw new SirIntegrityError(snapshotId, 'Stored canonical snapshot digest does not match');
    }
    return CanonicalIdentity.freeze(snapshot);
  }

  /** Queries one record in an already authorized and resolved snapshot. */
  public async record(
    transaction: NarysTransaction,
    key: string,
    id: RecordId,
  ): Promise<SirRecord | undefined> {
    const row = await PostgresQuery.first<{ payload: string; version: string }>(
      transaction,
      sql`SELECT r.payload::text AS payload, s.schema_version AS version FROM sir_record r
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
    const statements = SirRdfStatements.assertedBy(snapshot);
    const classifications = SirRdfStatements.closure(
      statements.filter((fact) => fact.predicate === mapping.rdfType),
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_class_index (snapshot_pk, class_iri, record_id)`,
      classifications.flatMap(({ subject, object }) =>
        object.kind === 'iri' ? [[key, object.value, subject]] : [],
      ),
    );
    await PostgresQuery.insertRows(
      transaction,
      sql`INSERT INTO sir_reference_index (snapshot_pk, source_id, predicate_iri, target_id)`,
      statements.flatMap(({ subject, predicate, object }) =>
        object.kind === 'iri' && recordIds.has(object.value)
          ? [[key, subject, predicate, object.value]]
          : [],
      ),
    );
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

  async #readProvenance(transaction: NarysTransaction, key: string): Promise<object> {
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
    return PostgresSirRows.provenance(runs, assertions, supports, evidence);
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
