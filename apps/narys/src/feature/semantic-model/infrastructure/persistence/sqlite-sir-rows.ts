import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type {
  AssertionSupport,
  RecordId,
  SirRecord,
  Snapshot,
} from '../../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity } from '../../domain/canonical-identity';
import mapping from '../../domain/generated/admission-mapping.json';
import { SirIntegrityError } from '../../domain/sir-integrity-error';
import { SirRdfStatements } from '../../domain/sir-rdf-statements';
import type { SirSnapshotSchema } from '../serialization/sir-snapshot-schema';

type SirTransaction = Pick<BetterSQLite3Database, 'run' | 'get' | 'all'>;

interface SnapshotRow {
  readonly snapshotId: string;
  readonly sourceRevisionId: string;
  readonly schemaVersion: string;
  readonly analysisMode: string;
  readonly ontologyJson: string;
}

interface AssertionRow {
  readonly key: string;
  readonly kind: string;
  readonly subjectId: string | null;
  readonly predicateIri: string | null;
  readonly objectJson: string | null;
  readonly associationId: string | null;
}

/** Maps canonical SIR onto the SQLite rows owned by a single snapshot transaction. */
export class SqliteSirRows {
  constructor(private readonly schema: SirSnapshotSchema) {}

  /** Writes canonical contents and rebuildable indexes into an existing building snapshot. */
  write(transaction: SirTransaction, key: number, snapshot: Snapshot): void {
    for (const record of snapshot.records) {
      transaction.run(sql`INSERT INTO sir_record (snapshot_pk, record_id, payload)
        VALUES (${key}, ${record.id}, ${CanonicalIdentity.serialize(record)})`);
    }
    for (const association of snapshot.associations) {
      transaction.run(sql`INSERT INTO sir_association (snapshot_pk, association_id, kind, source_id, target_id)
        VALUES (${key}, ${association.id}, ${association.kind}, ${association.sourceId}, ${association.targetId})`);
    }
    for (const context of snapshot.contexts) {
      transaction.run(sql`INSERT INTO sir_context (snapshot_pk, context_id, payload)
        VALUES (${key}, ${context.id}, ${CanonicalIdentity.serialize(context)})`);
    }
    for (const run of snapshot.provenance.runs) {
      transaction.run(sql`INSERT INTO sir_producer_run (snapshot_pk, run_id, payload)
        VALUES (${key}, ${run.id}, ${CanonicalIdentity.serialize(run)})`);
    }
    this.writeCoverage(transaction, key, snapshot.coverage);
    this.writeProvenance(transaction, key, snapshot.provenance);
    this.rebuildIndexes(transaction, key, snapshot);
  }

  /** Reconstructs all canonical fields and rejects a payload whose stored digest no longer matches. */
  read(transaction: SirTransaction, key: number): Snapshot {
    const header =
      transaction.get<SnapshotRow>(sql`SELECT snapshot_id AS snapshotId, source_revision_id AS sourceRevisionId,
      schema_version AS schemaVersion, analysis_mode AS analysisMode, ontology_json AS ontologyJson
      FROM sir_snapshot WHERE snapshot_pk = ${key}`);
    if (header === undefined)
      throw new SirIntegrityError(String(key), 'Canonical snapshot is unavailable');
    const { ontologyJson, ...identity } = header;
    const persisted = {
      ...identity,
      ontology: SqliteSirRows.parse(ontologyJson),
      records: this.parseRows(
        transaction.all(sql`SELECT payload FROM sir_record WHERE snapshot_pk = ${key}`),
      ),
      associations:
        transaction.all(sql`SELECT association_id AS id, kind, source_id AS sourceId, target_id AS targetId
        FROM sir_association WHERE snapshot_pk = ${key}`),
      contexts: this.parseRows(
        transaction.all(sql`SELECT payload FROM sir_context WHERE snapshot_pk = ${key}`),
      ),
      coverage: this.readCoverage(transaction, key),
      provenance: this.readProvenance(transaction, key),
    };
    const snapshot = this.schema.payload(persisted);
    const { snapshotId, ...body } = snapshot;
    if (CanonicalIdentity.snapshotId(body) !== snapshotId) {
      throw new SirIntegrityError(snapshotId, 'Stored canonical snapshot digest does not match');
    }
    return snapshot;
  }

  /** Queries one record in an already authorized and resolved snapshot. */
  record(transaction: SirTransaction, key: number, id: RecordId): SirRecord | undefined {
    const row = transaction.get<{ payload: string }>(sql`SELECT payload FROM sir_record
      WHERE snapshot_pk = ${key} AND record_id = ${id}`);
    return row === undefined ? undefined : this.schema.record(row.payload);
  }

  /** Rebuilds traversal indexes from admitted records without changing the canonical digest. */
  rebuildIndexes(transaction: SirTransaction, key: number, snapshot: Snapshot): void {
    transaction.run(sql`INSERT INTO sir_index_state (snapshot_pk, index_version, status) VALUES (${key}, '1', 'building')
      ON CONFLICT (snapshot_pk) DO UPDATE SET index_version = excluded.index_version, status = 'building'`);
    transaction.run(sql`DELETE FROM sir_reference_index WHERE snapshot_pk = ${key}`);
    transaction.run(sql`DELETE FROM sir_class_index WHERE snapshot_pk = ${key}`);
    const recordIds = new Set<string>(snapshot.records.map((record) => record.id));
    const statements = SirRdfStatements.assertedBy(snapshot);
    const classifications = SirRdfStatements.closure(
      statements.filter((fact) => fact.predicate === mapping.rdfType),
    );
    for (const { subject, object } of classifications) {
      if (object.kind === 'iri')
        transaction.run(
          sql`INSERT INTO sir_class_index VALUES (${key}, ${object.value}, ${subject})`,
        );
    }
    for (const { subject, predicate, object } of statements) {
      if (object.kind === 'iri' && recordIds.has(object.value)) {
        transaction.run(
          sql`INSERT INTO sir_reference_index VALUES (${key}, ${subject}, ${predicate}, ${object.value})`,
        );
      }
    }
    transaction.run(sql`UPDATE sir_index_state SET status = 'ready' WHERE snapshot_pk = ${key}`);
  }

  private writeCoverage(
    transaction: SirTransaction,
    key: number,
    coverage: Snapshot['coverage'],
  ): void {
    for (const { subjectId, analysis, status, gapIds } of coverage) {
      transaction.run(
        sql`INSERT INTO sir_coverage VALUES (${key}, ${subjectId}, ${analysis}, ${status})`,
      );
      for (const gap of gapIds) {
        transaction.run(
          sql`INSERT INTO sir_coverage_gap VALUES (${key}, ${subjectId}, ${analysis}, ${gap})`,
        );
      }
    }
  }

  private writeProvenance(
    transaction: SirTransaction,
    key: number,
    provenance: Snapshot['provenance'],
  ): void {
    for (const { supports, ...fact } of provenance.facts) {
      const id = `fact:${CanonicalIdentity.sha256(CanonicalIdentity.serialize(fact))}`;
      transaction.run(sql`INSERT INTO sir_assertion (snapshot_pk, assertion_key, kind, subject_id, predicate_iri, object_json)
        VALUES (${key}, ${id}, 'fact', ${fact.subjectId}, ${fact.predicateIri}, ${CanonicalIdentity.serialize(fact.object)})`);
      this.writeSupports(transaction, key, id, supports);
    }
    for (const { associationId, supports } of provenance.associations) {
      transaction.run(sql`INSERT INTO sir_assertion (snapshot_pk, assertion_key, kind, association_id)
        VALUES (${key}, ${associationId}, 'association', ${associationId})`);
      this.writeSupports(transaction, key, associationId, supports);
    }
  }

  private writeSupports(
    transaction: SirTransaction,
    key: number,
    assertion: string,
    supports: readonly AssertionSupport[],
  ): void {
    for (const { runId, contextId, basis, evidenceIds } of supports) {
      const support = CanonicalIdentity.sha256(
        CanonicalIdentity.tuple([runId, contextId ?? null, basis]),
      );
      transaction.run(sql`INSERT INTO sir_assertion_support VALUES
        (${key}, ${assertion}, ${support}, ${runId}, ${contextId ?? null}, ${basis})`);
      for (const evidence of evidenceIds) {
        transaction.run(
          sql`INSERT INTO sir_support_evidence VALUES (${key}, ${assertion}, ${support}, ${evidence})`,
        );
      }
    }
  }

  private readCoverage(transaction: SirTransaction, key: number): readonly unknown[] {
    const entries = transaction.all<{ subjectId: string; analysis: string; status: string }>(sql`
      SELECT subject_id AS subjectId, analysis, status FROM sir_coverage WHERE snapshot_pk = ${key}`);
    const gaps = transaction.all<{ subjectId: string; analysis: string; gapId: string }>(sql`
      SELECT subject_id AS subjectId, analysis, gap_id AS gapId FROM sir_coverage_gap WHERE snapshot_pk = ${key}`);
    const bySubject = new Map<string, string[]>();
    for (const { subjectId, analysis, gapId } of gaps) {
      this.append(bySubject, CanonicalIdentity.tuple([subjectId, analysis]), gapId);
    }
    return entries.map((entry) => ({
      ...entry,
      gapIds: bySubject.get(CanonicalIdentity.tuple([entry.subjectId, entry.analysis])) ?? [],
    }));
  }

  private readProvenance(transaction: SirTransaction, key: number): object {
    const runs = this.parseRows(
      transaction.all(sql`SELECT payload FROM sir_producer_run WHERE snapshot_pk = ${key}`),
    );
    const assertions =
      transaction.all<AssertionRow>(sql`SELECT assertion_key AS key, kind, subject_id AS subjectId,
      predicate_iri AS predicateIri, object_json AS objectJson, association_id AS associationId
      FROM sir_assertion WHERE snapshot_pk = ${key}`);
    const supports = this.readSupports(transaction, key);
    const associations: unknown[] = [];
    const facts: unknown[] = [];
    for (const assertion of assertions) {
      const support = supports.get(assertion.key) ?? [];
      if (assertion.kind === 'association')
        associations.push({ associationId: assertion.associationId, supports: support });
      else if (assertion.kind === 'fact' && assertion.objectJson !== null) {
        facts.push({
          subjectId: assertion.subjectId,
          predicateIri: assertion.predicateIri,
          object: SqliteSirRows.parse(assertion.objectJson),
          supports: support,
        });
      } else throw new SirIntegrityError(assertion.key, 'Stored assertion has an invalid shape');
    }
    return { runs, facts, associations };
  }

  private readSupports(
    transaction: SirTransaction,
    key: number,
  ): ReadonlyMap<string, readonly unknown[]> {
    const supports = transaction.all<{
      assertion: string;
      support: string;
      runId: string;
      contextId: string | null;
      basis: string;
    }>(sql`
      SELECT assertion_key AS assertion, support_key AS support, run_id AS runId, context_id AS contextId, basis
      FROM sir_assertion_support WHERE snapshot_pk = ${key}`);
    const evidence = transaction.all<{
      assertion: string;
      support: string;
      evidenceId: string;
    }>(sql`
      SELECT assertion_key AS assertion, support_key AS support, evidence_id AS evidenceId
      FROM sir_support_evidence WHERE snapshot_pk = ${key}`);
    const bySupport = new Map<string, string[]>();
    const byAssertion = new Map<string, unknown[]>();
    for (const { assertion, support, evidenceId } of evidence) {
      this.append(bySupport, CanonicalIdentity.tuple([assertion, support]), evidenceId);
    }
    for (const { assertion, support, runId, contextId, basis } of supports) {
      this.append(byAssertion, assertion, {
        runId,
        ...(contextId === null ? {} : { contextId }),
        basis,
        evidenceIds: bySupport.get(CanonicalIdentity.tuple([assertion, support])) ?? [],
      });
    }
    return byAssertion;
  }

  private parseRows(rows: readonly { readonly payload: string }[]): readonly unknown[] {
    return rows.map(({ payload }) => SqliteSirRows.parse(payload));
  }

  private static parse(serialized: string): unknown {
    return JSON.parse(serialized);
  }

  private append<Value>(map: Map<string, Value[]>, key: string, value: Value): void {
    const values = map.get(key) ?? [];
    values.push(value);
    map.set(key, values);
  }
}
