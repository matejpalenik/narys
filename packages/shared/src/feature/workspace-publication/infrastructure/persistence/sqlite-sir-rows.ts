import type Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { AssertionSupport, RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

type SirTransaction = Pick<BetterSQLite3Database, 'run' | 'get' | 'all'>;

interface SupportInserts {
  readonly support: Database.Statement<[number, string, string, string, string | null, string]>;
  readonly evidence: Database.Statement<[number, string, string, string]>;
}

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
  constructor(
    private readonly schema: SirSnapshotSchema,
    private readonly sqlite: Pick<Database.Database, 'prepare' | 'inTransaction'>,
  ) {}

  /** Writes canonical contents and rebuildable indexes into an existing building snapshot. */
  write(transaction: SirTransaction, key: number, snapshot: Snapshot): void {
    if (!this.sqlite.inTransaction)
      throw new SirIntegrityError(
        snapshot.snapshotId,
        'SIR rows require a publication transaction',
      );
    const records = this.sqlite.prepare<[number, string, string]>(
      'INSERT INTO sir_record (snapshot_pk, record_id, payload) VALUES (?, ?, ?)',
    );
    const associations = this.sqlite.prepare<[number, string, string, string, string]>(
      `INSERT INTO sir_association (snapshot_pk, association_id, kind, source_id, target_id)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const contexts = this.sqlite.prepare<[number, string, string]>(
      'INSERT INTO sir_context (snapshot_pk, context_id, payload) VALUES (?, ?, ?)',
    );
    const runs = this.sqlite.prepare<[number, string, string]>(
      'INSERT INTO sir_producer_run (snapshot_pk, run_id, payload) VALUES (?, ?, ?)',
    );
    for (const record of snapshot.records) {
      records.run(key, record.id, CanonicalIdentity.serialize(record));
    }
    for (const association of snapshot.associations) {
      associations.run(
        key,
        association.id,
        association.kind,
        association.sourceId,
        association.targetId,
      );
    }
    for (const context of snapshot.contexts) {
      contexts.run(key, context.id, CanonicalIdentity.serialize(context));
    }
    for (const run of snapshot.provenance.runs) {
      runs.run(key, run.id, CanonicalIdentity.serialize(run));
    }
    this.writeCoverage(key, snapshot.coverage);
    this.writeProvenance(key, snapshot.provenance);
    this.rebuildIndexes(transaction, key, snapshot);
  }

  /** Reconstructs all canonical fields and rejects a payload whose stored digest no longer matches. */
  read(transaction: SirTransaction, key: number): ReadableSirSnapshot {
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
    const snapshot = this.schema.persisted(header.schemaVersion, persisted);
    const { snapshotId, ...body } = snapshot;
    if (CanonicalIdentity.snapshotId(body) !== snapshotId) {
      throw new SirIntegrityError(snapshotId, 'Stored canonical snapshot digest does not match');
    }
    return snapshot;
  }

  /** Queries one record in an already authorized and resolved snapshot. */
  record(transaction: SirTransaction, key: number, id: RecordId): SirRecord | undefined {
    const row = transaction.get<{ payload: string; version: string }>(
      sql`SELECT r.payload, s.schema_version AS version FROM sir_record r
        JOIN sir_snapshot s ON s.snapshot_pk = r.snapshot_pk
        WHERE r.snapshot_pk = ${key} AND r.record_id = ${id}`,
    );
    return row === undefined ? undefined : this.schema.record(row.payload, row.version);
  }

  /** Rebuilds traversal indexes from admitted records without changing the canonical digest. */
  private rebuildIndexes(transaction: SirTransaction, key: number, snapshot: Snapshot): void {
    transaction.run(sql`INSERT INTO sir_index_state (snapshot_pk, index_version, status) VALUES (${key}, '1', 'building')
      ON CONFLICT (snapshot_pk) DO UPDATE SET index_version = excluded.index_version, status = 'building'`);
    transaction.run(sql`DELETE FROM sir_reference_index WHERE snapshot_pk = ${key}`);
    transaction.run(sql`DELETE FROM sir_class_index WHERE snapshot_pk = ${key}`);
    const classes = this.sqlite.prepare<[number, string, string]>(
      'INSERT INTO sir_class_index VALUES (?, ?, ?)',
    );
    const references = this.sqlite.prepare<[number, string, string, string]>(
      'INSERT INTO sir_reference_index VALUES (?, ?, ?, ?)',
    );
    const recordIds = new Set<string>(snapshot.records.map((record) => record.id));
    const statements = SirRdfStatements.assertedBy(snapshot);
    const classifications = SirRdfStatements.closure(
      statements.filter((fact) => fact.predicate === mapping.rdfType),
    );
    for (const { subject, object } of classifications) {
      if (object.kind === 'iri') classes.run(key, object.value, subject);
    }
    for (const { subject, predicate, object } of statements) {
      if (object.kind === 'iri' && recordIds.has(object.value)) {
        references.run(key, subject, predicate, object.value);
      }
    }
    transaction.run(sql`UPDATE sir_index_state SET status = 'ready' WHERE snapshot_pk = ${key}`);
  }

  private writeCoverage(key: number, coverage: Snapshot['coverage']): void {
    const insert = this.sqlite.prepare<[number, string, string, string]>(
      'INSERT INTO sir_coverage VALUES (?, ?, ?, ?)',
    );
    const gapInsert = this.sqlite.prepare<[number, string, string, string]>(
      'INSERT INTO sir_coverage_gap VALUES (?, ?, ?, ?)',
    );
    for (const { subjectId, analysis, status, gapIds } of coverage) {
      insert.run(key, subjectId, analysis, status);
      for (const gap of gapIds) {
        gapInsert.run(key, subjectId, analysis, gap);
      }
    }
  }

  private writeProvenance(key: number, provenance: Snapshot['provenance']): void {
    const factInsert = this.sqlite.prepare<[number, string, string, string, string]>(
      `INSERT INTO sir_assertion (snapshot_pk, assertion_key, kind, subject_id, predicate_iri, object_json)
       VALUES (?, ?, 'fact', ?, ?, ?)`,
    );
    const associationInsert = this.sqlite.prepare<[number, string, string]>(
      `INSERT INTO sir_assertion (snapshot_pk, assertion_key, kind, association_id)
       VALUES (?, ?, 'association', ?)`,
    );
    const supportInserts: SupportInserts = {
      support: this.sqlite.prepare('INSERT INTO sir_assertion_support VALUES (?, ?, ?, ?, ?, ?)'),
      evidence: this.sqlite.prepare('INSERT INTO sir_support_evidence VALUES (?, ?, ?, ?)'),
    };
    for (const { supports, ...fact } of provenance.facts) {
      const id = `fact:${CanonicalIdentity.sha256(CanonicalIdentity.serialize(fact))}`;
      factInsert.run(
        key,
        id,
        fact.subjectId,
        fact.predicateIri,
        CanonicalIdentity.serialize(fact.object),
      );
      this.writeSupports(supportInserts, key, id, supports);
    }
    for (const { associationId, supports } of provenance.associations) {
      associationInsert.run(key, associationId, associationId);
      this.writeSupports(supportInserts, key, associationId, supports);
    }
  }

  private writeSupports(
    inserts: SupportInserts,
    key: number,
    assertion: string,
    supports: readonly AssertionSupport[],
  ): void {
    for (const { runId, contextId, basis, evidenceIds } of supports) {
      const support = CanonicalIdentity.sha256(
        CanonicalIdentity.tuple([runId, contextId ?? null, basis]),
      );
      inserts.support.run(key, assertion, support, runId, contextId ?? null, basis);
      for (const evidence of evidenceIds) {
        inserts.evidence.run(key, assertion, support, evidence);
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
