import { sql, type SQL } from 'drizzle-orm';
import type {
  Association,
  FactProvenance,
  Context,
  RecordId,
  Record_SourceRevision,
  SirRecord,
  SnapshotId,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  architectureComparisonPolicy,
  architectureComparisonVersion,
  legacyArchitectureComparisonPolicy,
  type ArchitecturePairPreview,
  type ArchitecturePairReference,
} from '@narys/semantic-model/domain/architecture-comparison';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import type { RetainedSourceExcerpt } from '@narys/semantic-model/domain/source-evidence';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  SirSchemaError,
  type SirSnapshotSchema,
} from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { ProjectionScopeError } from '@narys/projection/engine';
import registry from '@narys/projection/mapping-registry.json';
import type { EvidenceLocation } from '@narys/projection/inspector-model';
import {
  SourceBindingPolicy,
  type SourceBindingPolicyId,
} from '@narys/semantic-model/domain/source-binding-policy';
import {
  StructureReadError,
  type StructureAssociationLookup,
  type StructureFactsReader,
  type SqlWriteLookup,
  type StructureProvenanceLookup,
  type StructureReadControl,
  type StructureReadResult,
  type StructureTargetPage,
  type StructureRecordPage,
  type StructureReferencePage,
  boundaryKinds,
  type StructureReadSnapshot,
} from '@narys/projection/structural-projection-read';
import {
  PostgresDatabase,
  type NarysDatabase,
  type NarysTransaction,
  type PostgresCheckoutTiming,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import {
  PostgresSirRows,
  type SirAssertionRow,
  type SirCoverageGapRow,
  type SirCoverageRow,
  type SirSupportEvidenceRow,
  type SirSupportRow,
} from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import type { VerifiedSirSeal } from '@narys/shared/workspace-publication';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';
import { PostgresComparisonIntervals } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-comparison-intervals';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type {
  ScopedInitialProjection,
  ScopedStructureStore,
  ScopedStructureTarget,
} from '../../application/projection/sir-workspace-reads';
import {
  ScopedReadTrace,
  scopedReadPhase as phase,
} from '../../application/projection/scoped-read-trace';

type PayloadRow = { readonly payload: string };
const readOnly = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
const sqlWriteReference = {
  'claims-by-handoff': sql`kind = 'backend_sql_bridge.WriteClaim'
    AND narys_sir_index_json(payload)->'extensions'->'backend_sql_bridge.backendHandoff'->>0`,
  'claims-by-effect': sql`kind = 'backend_sql_bridge.WriteClaim'
    AND narys_sir_index_json(payload)->'extensions'->'backend_sql_bridge.sqlWriteEffect'->>0`,
  'effects-by-target-reference': sql`kind = 'sql_database.StatementEffect'
    AND narys_sir_index_json(payload)->'extensions'->'sql_database.actionTargetReference'->>0`,
  'target-references-by-table': sql`kind = 'sql_database.TargetReference'
    AND narys_sir_index_json(payload)->'extensions'->'sql_database.resolvesTo'->>0`,
  'paths-by-continuation': sql`kind = 'BehaviorPath' AND narys_sir_index_json(payload)->>'nextPathId'`,
} satisfies Record<SqlWriteLookup, SQL>;
const architectureKinds = Object.entries(registry.recordKinds).flatMap(([kind, mapping]) =>
  mapping.perspectives.some((perspective) => perspective === 'architecture') ? [kind] : [],
);

/** Resolves and rechecks the exact production seal around external authorization. */
export class PostgresStructureReads implements ScopedStructureStore {
  readonly #database: NarysDatabase;
  readonly #schema: SirSnapshotSchema;

  public constructor(database: NarysDatabase, schema: SirSnapshotSchema) {
    this.#database = database;
    this.#schema = schema;
  }

  /** Proves the web principal lacks ownership and mutation rights over sealed canonical facts. */
  public async requireReadPrivileges(): Promise<void> {
    const result = await PostgresQuery.first<{ allowed: boolean }>(
      this.#database,
      sql`
      WITH available_roles AS (
        SELECT oid, rolname, rolsuper, rolcreaterole, rolreplication FROM pg_roles
        WHERE rolname = current_user OR pg_has_role(oid, 'MEMBER')
      )
      SELECT NOT EXISTS (
        SELECT FROM available_roles r
        WHERE r.rolsuper OR r.rolcreaterole OR r.rolreplication
          OR r.rolname IN ('pg_read_server_files', 'pg_write_server_files',
            'pg_execute_server_program', 'pg_write_all_data', 'pg_maintain', 'pg_create_subscription')
          OR has_schema_privilege(r.oid, 'public', 'CREATE')
          OR has_parameter_privilege(r.oid, 'session_replication_role', 'SET')
      ) AND NOT EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN available_roles r
        WHERE n.nspname = 'public'
          AND c.relname IN ('sir_snapshot', 'sir_record', 'sir_record_block','sir_directory_binding','sir_directory_page', 'sir_resolved_record','sir_association', 'sir_context',
            'sir_coverage', 'sir_coverage_gap', 'sir_assertion', 'sir_assertion_support',
            'sir_support_evidence', 'sir_producer_run', 'sir_snapshot_verification',
            'sir_snapshot_payload_version', 'sir_architecture_pair', 'sir_completed_revision',
            'sir_reference_index','sir_class_index','sir_index_state','sir_traversal_page','sir_traversal_binding','sir_excerpt_block','sir_retained_excerpt', 'sir_workspace_head', 'sir_revision', 'sir_comparison',
            'merge_scan', 'merge_integration')
          AND (r.oid = c.relowner
            OR has_table_privilege(r.oid, c.oid, 'TRIGGER, TRUNCATE, INSERT, UPDATE, DELETE')
            OR has_any_column_privilege(r.oid, c.oid, 'INSERT, UPDATE'))
      ) AND NOT EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN available_roles r
        WHERE n.nspname = 'public' AND c.relname = 'sir_worker_job'
          AND (r.oid = c.relowner
            OR has_table_privilege(r.oid, c.oid, 'TRIGGER, TRUNCATE, INSERT, UPDATE, DELETE')
            OR has_any_column_privilege(r.oid, c.oid, 'UPDATE')
            OR EXISTS (
              SELECT FROM pg_attribute a WHERE a.attrelid = c.oid
                AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname NOT IN ('workspace_id', 'revision_identifier', 'created_at', 'next_attempt_at')
                AND has_column_privilege(r.oid, c.oid, a.attnum, 'INSERT')
            ))
      ) AND NOT EXISTS (
        SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN available_roles r ON r.oid = p.proowner
        WHERE n.nspname = 'public'
          AND p.proname IN ('sir_note_sealed_payload_change', 'sir_guard_snapshot',
            'sir_guard_record_format','sir_derive_record','sir_record_text','sir_record_lookups','sir_guard_binding','sir_block_immutable','sir_guard_snapshot_payload', 'sir_guard_payload_truncation', 'sir_guard_workspace_head')
      ) AND NOT pg_has_role(d.datdba, 'MEMBER')
      AND has_table_privilege('public.sir_snapshot_verification', 'SELECT')
      AND has_table_privilege('public.sir_directory_binding','SELECT')
      AND has_table_privilege('public.sir_directory_page','SELECT')
      AND has_table_privilege('public.sir_record_block','SELECT')
      AND has_table_privilege('public.sir_resolved_record','SELECT')
      AND has_table_privilege('public.sir_traversal_binding','SELECT')
      AND has_table_privilege('public.sir_traversal_page','SELECT')
      AND has_table_privilege('public.sir_page_reference','SELECT')
      AND has_table_privilege('public.sir_excerpt_block','SELECT')
      AND has_table_privilege('public.sir_snapshot_payload_version', 'SELECT') AS allowed
      FROM pg_database d WHERE d.datname = current_database()`,
    );
    if (result?.allowed !== true)
      throw new Error('The scoped projection pilot requires a restricted PostgreSQL reader role.');
  }

  /** Find the current map without choosing a legacy lens or restoring the payload. */
  public async activeSnapshotId(
    workspaceId: string,
    control: StructureReadControl,
  ): Promise<StructureReadResult<SnapshotId>> {
    return this.#run<SnapshotId>(control, async (tx) => {
      const [row] = await new ScopedPostgresQuery(tx, control).rows<{ snapshotId: string }>(
        sql`
        SELECT s.snapshot_id AS "snapshotId" FROM sir_workspace_head h
        JOIN sir_snapshot s ON s.workspace_id=h.workspace_id AND s.snapshot_pk=h.active_snapshot_pk
        WHERE h.workspace_id=${workspaceId} AND s.state='sealed' AND s.admission_mode='production'
      `,
        1,
      );
      return row
        ? { kind: 'ready', value: CanonicalIdentity.decodeSnapshotId(row.snapshotId) }
        : { kind: 'failed', reason: 'unavailable' };
    });
  }

  /** Selects the entry using only relevant keys under the exact production seal. */
  public async initialAnchor(
    workspaceId: string,
    requested: SnapshotId | undefined,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ScopedInitialProjection>> {
    return this.#run<ScopedInitialProjection>(control, async (tx) => {
      const query = new ScopedPostgresQuery(tx, control);
      const [input] = await query.rows<{ snapshotId: string; version: string }>(
        sql`
          SELECT s.snapshot_id AS "snapshotId", s.schema_version AS version FROM sir_snapshot s
          WHERE s.workspace_id = ${workspaceId} AND s.state = 'sealed' AND s.admission_mode = 'production'
            AND ${
              requested === undefined
                ? sql`s.snapshot_pk = (SELECT active_snapshot_pk FROM sir_workspace_head WHERE workspace_id = ${workspaceId})`
                : sql`s.snapshot_id = ${requested}`
            }
        `,
        1,
      );
      if (input === undefined) return { kind: 'failed', reason: 'unavailable' };
      if (input.version === '0.1.0-draft.3') return { kind: 'failed', reason: 'outside-pilot' };
      if (input.version !== '0.1.0-draft.4') return { kind: 'failed', reason: 'unavailable' };
      const snapshotId = CanonicalIdentity.decodeSnapshotId(input.snapshotId);
      const proof = await this.#proof(tx, workspaceId, snapshotId, control);
      if (proof === undefined) return { kind: 'failed', reason: 'unavailable' };

      const key = proof.snapshotKey;
      const systems = await query.rows<{ id: string }>(
        sql`SELECT record_id AS id FROM sir_record
          WHERE snapshot_pk = ${key} AND kind = 'System' AND narys_sir_has_description(payload)`,
        2,
      );
      if (systems.length === 1 && systems[0] !== undefined) {
        const [described] = await query.rows<{ id: string }>(
          sql`SELECT record_id AS id FROM sir_record
            WHERE snapshot_pk = ${key} AND kind IN ('Component', 'Application')
              AND narys_sir_has_description(payload)`,
          1,
        );
        if (described !== undefined)
          return {
            kind: 'ready',
            value: {
              snapshotId,
              root: {
                recordId: CanonicalIdentity.decodeRecordId(systems[0].id),
                lens: 'structure',
              },
            },
          };
      }

      const exposed = (kinds: readonly string[]) =>
        query.rows<{ id: string }>(
          sql`SELECT DISTINCT a.source_id AS id
            FROM sir_association a JOIN sir_record r
              ON r.snapshot_pk = a.snapshot_pk AND r.record_id = a.source_id
            WHERE a.snapshot_pk = ${key} AND a.kind = 'ExposesOperation'
              AND r.kind IN (${sql.join(
                kinds.map((kind) => sql`${kind}`),
                sql`, `,
              )})
            ORDER BY a.source_id`,
          2,
        );
      const applications = await exposed([RecordKinds.Application]);
      const boundaries =
        applications.length === 1
          ? applications
          : applications.length === 0
            ? await exposed(architectureKinds)
            : applications;
      if (boundaries.length === 1 && boundaries[0] !== undefined)
        return {
          kind: 'ready',
          value: {
            snapshotId,
            root: {
              recordId: CanonicalIdentity.decodeRecordId(boundaries[0].id),
              lens: 'capabilities',
            },
          },
        };

      const bodies = await query.rows<{ id: string }>(
        sql`SELECT record_id AS id FROM sir_record
          WHERE snapshot_pk = ${key} AND kind = 'Sequence' AND placement_kind = 'root'`,
        2,
      );
      return {
        kind: 'ready',
        value: {
          snapshotId,
          ...(bodies.length === 1 && bodies[0] !== undefined
            ? {
                root: {
                  recordId: CanonicalIdentity.decodeRecordId(bodies[0].id),
                  lens: 'behaviour',
                },
              }
            : {}),
        },
      };
    });
  }

  /** Resolves the exact seal and complete source origins without reading semantic neighbors. */
  public async resolve(
    workspaceId: string,
    snapshotId: SnapshotId,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ScopedStructureTarget>> {
    return this.#run(control, async (tx) => {
      const target = await this.#target(tx, workspaceId, snapshotId, control);
      if (target === undefined) {
        control.charge('statements', 1);
        control.charge('rows', 1);
        const row = await PostgresQuery.first<{ version: string }>(
          tx,
          sql`
          SELECT schema_version AS version FROM sir_snapshot WHERE workspace_id = ${workspaceId}
          AND snapshot_id = ${snapshotId} AND state = 'sealed' AND admission_mode = 'production'`,
        );
        return {
          kind: 'failed',
          reason: row?.version === '0.1.0-draft.3' ? 'outside-pilot' : 'unavailable',
        };
      }
      return { kind: 'ready', value: target };
    });
  }

  /** Runs the engine's read operations in the verified, repeatable database view. */
  public async read<Value>(
    target: ScopedStructureTarget,
    control: StructureReadControl,
    read: (reader: StructureFactsReader) => Promise<StructureReadResult<Value>>,
  ): Promise<StructureReadResult<Value>> {
    return this.#run(control, async (tx) => {
      const current = await this.#target(
        tx,
        target.seal.workspaceId,
        target.seal.snapshotId,
        control,
      );
      if (
        current === undefined ||
        CanonicalIdentity.serialize(current) !== CanonicalIdentity.serialize(target)
      )
        return { kind: 'failed', reason: 'unavailable' };
      const query = new ScopedPostgresQuery(tx, control);
      const contexts = await query.rows<{ exists: boolean }>(
        sql`
        SELECT EXISTS(SELECT FROM sir_context WHERE snapshot_pk = ${current.seal.snapshotKey}) AS exists`,
        1,
      );
      return read(
        new PostgresStructureFacts(current, contexts[0]?.exists === false, query, this.#schema),
      );
    });
  }

  /** Loads one previously registered exact projection request. */
  public async issuedRequest(
    workspaceId: string,
    snapshotId: SnapshotId,
    sceneId: string,
    control: StructureReadControl,
  ): Promise<StructureReadResult<unknown>> {
    return this.#run(control, async (tx) => {
      const query = new ScopedPostgresQuery(tx, control);
      const [row] = await query.rows<{ request: unknown }>(
        sql`
        SELECT request_json AS request
        FROM sir_scene_request r JOIN sir_snapshot s ON s.snapshot_pk = r.snapshot_pk
        WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${snapshotId}
          AND s.state = 'sealed' AND s.admission_mode = 'production' AND r.scene_id = ${sceneId}`,
        1,
      );
      return row === undefined
        ? { kind: 'failed', reason: 'unavailable' }
        : { kind: 'ready', value: row.request };
    });
  }

  /** Reads only the committed byte interval identified by the inspected citation. */
  public async retainedExcerpt(
    target: ScopedStructureTarget,
    location: EvidenceLocation,
    control: StructureReadControl,
  ): Promise<StructureReadResult<RetainedSourceExcerpt | undefined>> {
    return this.#run(control, async (tx) => {
      const { seal } = target;
      const current = await this.#proof(tx, seal.workspaceId, seal.snapshotId, control);
      if (
        current === undefined ||
        CanonicalIdentity.serialize(current) !== CanonicalIdentity.serialize(seal)
      )
        return { kind: 'failed', reason: 'unavailable' };
      const query = new ScopedPostgresQuery(tx, control);
      const [row] = await query.rows<{
        location: Pick<RetainedSourceExcerpt, 'origin' | 'span'>;
        bytes: string;
        excerptSha256: string;
      }>(
        sql`
        SELECT location_json AS location, encode(coalesce(e.bytes,b.bytes), 'hex') AS bytes,
          e.excerpt_sha256 AS "excerptSha256"
        FROM sir_retained_excerpt e LEFT JOIN sir_excerpt_block b ON b.workspace_id=e.block_workspace_id AND b.excerpt_sha256=e.excerpt_sha256
        WHERE snapshot_pk = ${seal.snapshotKey}
          AND span_id = ${location.id} AND revision_id = ${location.revisionId}`,
        1,
      );
      return {
        kind: 'ready',
        value:
          row === undefined
            ? undefined
            : {
                ...row.location,
                bytes: Buffer.from(row.bytes, 'hex'),
                excerptSha256: row.excerptSha256,
              },
      };
    });
  }

  /** Loads identifiers for an exact retained pair or the latest visible comparison interval. */
  public async architecturePair(
    workspaceId: string,
    pairId: string | undefined,
    control: StructureReadControl,
    selection: 'latest' | 'correction' = 'latest',
  ): Promise<StructureReadResult<ArchitecturePairReference>> {
    return this.#run(control, async (tx) => {
      const query = new ScopedPostgresQuery(tx, control);
      const columns = sql`p.pair_id AS "pairId", p.baseline_snapshot_id AS baseline,
        p.target_snapshot_id AS target`;
      const currentPolicy = sql`(p.policy_version = ${architectureComparisonPolicy})`;
      const supportedPolicy = sql`p.policy_version IN (${architectureComparisonPolicy}, ${legacyArchitectureComparisonPolicy})`;
      const currentCorrection = sql`
        FROM sir_architecture_pair p
        JOIN sir_workspace_head h ON h.workspace_id = p.workspace_id
        JOIN sir_snapshot active ON active.workspace_id = h.workspace_id
          AND active.snapshot_pk = h.active_snapshot_pk AND active.snapshot_id = p.target_snapshot_id
        WHERE p.workspace_id = ${workspaceId} AND p.purpose = 'same-revision-correction'
          AND ${supportedPolicy}`;
      const statement =
        pairId !== undefined
          ? sql`SELECT ${columns} FROM sir_architecture_pair p WHERE p.workspace_id = ${workspaceId} AND p.pair_id = ${pairId}
            AND ${supportedPolicy}`
          : selection === 'correction'
            ? sql`SELECT ${columns} ${currentCorrection}
              ORDER BY p.integration_id COLLATE "C" DESC, ${currentPolicy} DESC`
            : sql`SELECT "pairId", baseline, target FROM (
            SELECT ${columns}, 0 AS priority, i.committed_at AS time, i.id AS ordering,
              ${currentPolicy} AS preferred
            FROM sir_architecture_pair p
            JOIN (${PostgresComparisonIntervals.forWorkspace(workspaceId)}) i
            ON i.workspace_id = p.workspace_id AND i.id = p.integration_id AND i.purpose = p.purpose
            JOIN sir_completed_revision b ON b.workspace_id = i.workspace_id AND b.revision_identifier = i.baseline
              AND b.snapshot_id = p.baseline_snapshot_id
            JOIN sir_completed_revision t ON t.workspace_id = i.workspace_id AND t.revision_identifier = i.target
              AND t.snapshot_id = p.target_snapshot_id
            WHERE ${supportedPolicy}
            UNION ALL
            SELECT ${columns}, 1 AS priority, '' AS time, p.integration_id AS ordering,
              ${currentPolicy} AS preferred
            ${currentCorrection}
          ) choices ORDER BY priority, time COLLATE "C" DESC,
            CASE WHEN priority = 1 THEN ordering END COLLATE "C" DESC,
            CASE WHEN priority = 0 THEN ordering END COLLATE "C", preferred DESC, "pairId"`;
      const [row] = await query.rows<{ pairId: string; baseline: string; target: string }>(
        statement,
        1,
      );
      if (row === undefined) return { kind: 'failed', reason: 'unavailable' };
      return {
        kind: 'ready',
        value: {
          pairId: row.pairId,
          baseline: CanonicalIdentity.decodeSnapshotId(row.baseline),
          target: CanonicalIdentity.decodeSnapshotId(row.target),
        },
      };
    });
  }

  /** Returns a bounded preview and exact counts from the already identified immutable pair. */
  public async architecturePreview(
    workspaceId: string,
    pair: ArchitecturePairReference,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ArchitecturePairPreview>> {
    return this.#run(control, async (tx) => {
      const query = new ScopedPostgresQuery(tx, control);
      const [row] = await query.rows<{
        preview: Omit<ArchitecturePairPreview, 'relationshipLabels'>;
      }>(
        sql`
        SELECT (p.result_json - 'subjectChanges' - 'relationshipChanges')
          || jsonb_build_object(
            'subjectCount', jsonb_array_length(p.result_json->'subjectChanges'),
            'relationshipCount', jsonb_array_length(p.result_json->'relationshipChanges'),
            'changedSubjectCount', jsonb_array_length(jsonb_path_query_array(
              p.result_json, '$.subjectChanges[*] ? (@.kind != "unchanged")'
            )),
            'changedRelationshipCount', jsonb_array_length(jsonb_path_query_array(
              p.result_json, '$.relationshipChanges[*] ? (@.kind != "unchanged")'
            )),
            'subjectChanges', (${this.#changedComparisonRows('subjectChanges')}),
            'relationshipChanges', (${this.#changedComparisonRows('relationshipChanges')})
          ) AS preview
        FROM sir_architecture_pair p
        WHERE p.workspace_id = ${workspaceId} AND p.pair_id = ${pair.pairId}
          AND p.baseline_snapshot_id = ${pair.baseline} AND p.target_snapshot_id = ${pair.target}
          AND p.policy_version IN (${architectureComparisonPolicy}, ${legacyArchitectureComparisonPolicy})
          AND p.result_json->>'schemaVersion' = ${architectureComparisonVersion}`,
        1,
      );
      if (row === undefined) return { kind: 'failed', reason: 'unavailable' };
      const before = new Set<RecordId>();
      const after = new Set<RecordId>();
      for (const change of row.preview.relationshipChanges) {
        if ('before' in change && change.before !== undefined) {
          before.add(change.before.sourceId);
          before.add(change.before.targetId);
        }
        if ('after' in change && change.after !== undefined) {
          after.add(change.after.sourceId);
          after.add(change.after.targetId);
        }
      }
      const baseline = await this.#comparisonLabels(query, workspaceId, pair.baseline, [...before]);
      const target = await this.#comparisonLabels(query, workspaceId, pair.target, [...after]);
      return {
        kind: 'ready',
        value: { ...row.preview, relationshipLabels: { baseline, target } },
      };
    });
  }

  async #comparisonLabels(
    query: ScopedPostgresQuery,
    workspaceId: string,
    snapshotId: SnapshotId,
    ids: readonly RecordId[],
  ): Promise<{ id: RecordId; label: string }[]> {
    const records = await query.batches<{ id: string; name: string | null; kind: string }>(
      ids,
      (list) => sql`
        SELECT r.record_id AS id, r.descriptive_name AS name, r.kind
        FROM sir_snapshot s JOIN sir_record r ON r.snapshot_pk = s.snapshot_pk
        WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${snapshotId}
          AND s.state = 'sealed' AND s.admission_mode = 'production' AND r.record_id IN (${list})
        ORDER BY r.record_id COLLATE "C"`,
      true,
    );
    return records.map(({ id, name, kind }) => ({
      id: CanonicalIdentity.decodeRecordId(id),
      label: name?.trim() || kind,
    }));
  }

  #changedComparisonRows(key: 'subjectChanges' | 'relationshipChanges'): SQL {
    return sql`
      SELECT COALESCE(jsonb_agg(change.value ORDER BY change.position), '[]'::jsonb)
      FROM (
        SELECT value, position FROM jsonb_array_elements(p.result_json->${key}::text)
          WITH ORDINALITY AS item(value, position)
        WHERE value->>'kind' <> 'unchanged'
        ORDER BY position LIMIT 24
      ) change`;
  }

  /** Registers a complete result only with the verified seal still at its exact version. */
  public async rememberIssued(
    target: ScopedStructureTarget,
    scene: { readonly sceneId: string; readonly request: unknown },
    control: StructureReadControl,
  ): Promise<StructureReadResult<void>> {
    return this.#run(
      control,
      async (tx) => {
        control.charge('statements', 1);
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock_shared(${target.seal.snapshotKey}::bigint)`,
        );
        // READ COMMITTED observes any repair that finished while this transaction waited.
        const proof = await this.#proof(
          tx,
          target.seal.workspaceId,
          target.seal.snapshotId,
          control,
        );
        if (
          proof === undefined ||
          CanonicalIdentity.serialize(proof) !== CanonicalIdentity.serialize(target.seal)
        )
          return { kind: 'failed', reason: 'unavailable' };
        const request = JSON.stringify(scene.request);
        control.charge('bytes', Buffer.byteLength(request));
        control.charge('statements', 1);
        await tx.execute(sql`
        INSERT INTO sir_scene_request (snapshot_pk, scene_id, request_json)
        VALUES (${proof.snapshotKey}, ${scene.sceneId}, ${request})
        ON CONFLICT (snapshot_pk, scene_id) DO NOTHING`);
        return { kind: 'ready', value: undefined };
      },
      false,
    );
  }

  async #target(
    tx: NarysTransaction,
    workspaceId: string,
    snapshotId: SnapshotId,
    control: StructureReadControl,
  ): Promise<ScopedStructureTarget | undefined> {
    const seal = await this.#proof(tx, workspaceId, snapshotId, control);
    if (seal === undefined) return undefined;
    if (seal.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    const query = new ScopedPostgresQuery(tx, control);
    const origins: Record_SourceRevision[] = [];
    for (const { payload } of await query.rows<PayloadRow>(sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${seal.snapshotKey} AND kind = 'SourceRevision'`)) {
      const record = this.#schema.record(payload, seal.schemaVersion);
      if (record.kind !== RecordKinds.SourceRevision) throw new StructureReadError('unavailable');
      origins.push(record);
    }
    const primary = origins.find(({ id }) => id === seal.sourceRevisionId);
    if (primary === undefined) return undefined;
    return {
      seal,
      origins,
      snapshot: { snapshotId, schemaVersion: seal.schemaVersion, sourceRevisionId: primary.id },
    };
  }

  async #proof(
    tx: NarysTransaction,
    workspaceId: string,
    snapshotId: SnapshotId,
    control: StructureReadControl,
  ): Promise<VerifiedSirSeal | undefined> {
    control.charge('statements', 1);
    control.charge('rows', 1);
    const proof = await ScopedReadTrace.measureAsync(control, phase.integrity, () =>
      PostgresSirSealVerification.current(tx, workspaceId, snapshotId),
    );
    control.charge('bytes', Buffer.byteLength(JSON.stringify(proof ?? null)));
    return proof;
  }

  async #run<Value>(
    control: StructureReadControl,
    operation: (transaction: NarysTransaction) => Promise<StructureReadResult<Value>>,
    readOnlyOperation = true,
  ): Promise<StructureReadResult<Value>> {
    const trace = ScopedReadTrace.forControl(control);
    const checkout: PostgresCheckoutTiming | undefined = trace === undefined ? undefined : {};
    try {
      control.charge('statements', 1);
      return await PostgresDatabase.boundedTransaction(
        this.#database,
        control,
        operation,
        readOnlyOperation ? readOnly : { isolationLevel: 'read committed' },
        checkout,
      );
    } catch (error) {
      if (error instanceof StructureReadError) return { kind: 'failed', reason: error.reason };
      if (error instanceof ProjectionScopeError)
        return { kind: 'failed', reason: 'invalid-selection' };
      if (error instanceof SirSchemaError || error instanceof SirIntegrityError)
        return { kind: 'failed', reason: 'unavailable' };
      try {
        control.charge('items', 0);
      } catch (limit) {
        if (limit instanceof StructureReadError) return { kind: 'failed', reason: limit.reason };
        throw limit;
      }
      const cause = error instanceof Error ? error.cause : undefined;
      const expired =
        cause !== null && typeof cause === 'object' && 'code' in cause && cause.code === '57014';
      return { kind: 'failed', reason: expired ? 'deadline' : 'storage-failure' };
    } finally {
      if (checkout?.milliseconds !== undefined)
        trace?.record(phase.poolWait, checkout.milliseconds);
    }
  }
}

/** Executes complete indexed lookups within the request's remaining row and byte caps. */
class ScopedPostgresQuery {
  readonly #tx: NarysTransaction;
  readonly #control: StructureReadControl;

  public constructor(tx: NarysTransaction, control: StructureReadControl) {
    this.#tx = tx;
    this.#control = control;
  }

  public chargeExpansion(items: number): void {
    // The logical rows still count towards the bounded read, even when generated
    // locally. Leave the reserved continuation budget available on exhaustion.
    this.#control.charge('rows', items);
    this.#control.charge('items', items);
  }

  public chargeExpansionBytes(value: unknown): void {
    this.#control.charge('bytes', Buffer.byteLength(JSON.stringify(value)));
  }

  public async rows<Row extends Record<string, unknown>>(
    query: SQL,
    uniqueMaximum?: number,
  ): Promise<Row[]> {
    const limit = Math.min(
      this.#control.remaining('rows'),
      uniqueMaximum ?? Number.MAX_SAFE_INTEGER,
    );
    if (limit < 1) throw new StructureReadError('reader-limit');
    this.#control.charge('statements', 1);
    const result = await PostgresQuery.rows<{
      readonly row: Row | null;
      readonly narysCount: number;
      readonly narysBytes: string;
    }>(
      this.#tx,
      sql`
        WITH candidates AS MATERIALIZED (${query} LIMIT ${limit}),
        size AS (
          SELECT count(*)::int AS "narysCount",
                 COALESCE(sum(octet_length(row_to_json(candidates)::text)), 0) AS bytes
          FROM candidates
        )
        SELECT row_to_json(candidate) AS row, size."narysCount", size.bytes::text AS "narysBytes"
        FROM size LEFT JOIN LATERAL (
          SELECT * FROM candidates
          WHERE size.bytes <= ${this.#control.remaining('bytes')}
        ) candidate ON true`,
    );
    const totals = result[0];
    if (totals === undefined) throw new StructureReadError('storage-failure');
    this.#control.charge('rows', totals.narysCount);
    this.#control.charge('bytes', Number(totals.narysBytes));
    if (totals.narysCount === limit && (uniqueMaximum === undefined || uniqueMaximum > limit))
      throw new StructureReadError('reader-limit');
    const rows = result.flatMap(({ row }) => (row === null ? [] : [row]));
    if (rows.length !== totals.narysCount) throw new StructureReadError('storage-failure');
    return rows;
  }

  public async batches<Row extends Record<string, unknown>>(
    values: readonly string[],
    select: (list: SQL) => SQL,
    uniqueKeys = false,
  ): Promise<Row[]> {
    const found: Row[] = [];
    const keys = [...new Set(values)].sort();
    for (let offset = 0; offset < keys.length; offset += 128) {
      const batch = keys.slice(offset, offset + 128);
      const rows = await this.rows<Row>(
        select(this.list(batch)),
        uniqueKeys ? batch.length : undefined,
      );
      found.push(...rows);
    }
    return found;
  }

  public list(values: readonly string[]): SQL {
    return sql.join(
      values.map((value) => sql`${value}`),
      sql`, `,
    );
  }
}

/** Selects canonical rows in one already-verified snapshot transaction. */
class PostgresStructureFacts implements StructureFactsReader {
  public async orderedRecords({
    kinds,
    after,
    limit,
  }: StructureRecordPage): Promise<readonly RecordId[]> {
    if (kinds.some((kind) => kind !== RecordKinds.SourceModule && !boundaryKinds.includes(kind)))
      throw new StructureReadError('outside-pilot');
    if (kinds.length === 0) return [];
    const position = after === undefined ? sql.empty() : sql` AND record_id > ${after}`;
    const buckets = sql.join(
      [...new Set(kinds)].sort().map(
        (kind) => sql`
      (SELECT record_id FROM sir_record
       WHERE snapshot_pk = ${this.#key} AND kind = ${kind}${position}
       ORDER BY record_id LIMIT ${limit})`,
      ),
      sql` UNION ALL `,
    );
    const rows = await this.#query.rows<{ readonly id: string }>(
      sql`SELECT record_id AS id FROM (${buckets}) page ORDER BY record_id`,
      limit,
    );
    return rows.map(({ id }) => CanonicalIdentity.decodeRecordId(id));
  }

  public async orderedReferences({
    moduleId,
    after,
    limit,
  }: StructureReferencePage): Promise<readonly RecordId[]> {
    const position = after === undefined ? sql.empty() : sql` AND record_id > ${after}`;
    const rows = await this.#query.rows<{ readonly id: string }>(
      sql`
      SELECT record_id AS id FROM sir_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'WrittenModuleReference'
      AND narys_sir_index_json(payload)->>'moduleId' = ${moduleId}${position}
      ORDER BY record_id`,
      limit,
    );
    return rows.map(({ id }) => CanonicalIdentity.decodeRecordId(id));
  }

  public async sourceBindingPolicy(): Promise<SourceBindingPolicyId> {
    const versions = await this.#query.rows<{ readonly version: unknown }>(
      sql`SELECT DISTINCT payload->>'producerVersion' AS version FROM sir_producer_run
      WHERE snapshot_pk = ${this.#key} AND payload->>'producer' = ${SourceBindingPolicy.producer}`,
      2,
    );
    return SourceBindingPolicy.fromVersions(versions.map(({ version }) => version));
  }

  public async sourceModules(): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.rows<PayloadRow>(sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'SourceModule'
    `),
    );
  }

  public readonly snapshot: StructureReadSnapshot;
  readonly #key: string;
  readonly #pages: boolean;
  readonly #directory: boolean;
  readonly #query: ScopedPostgresQuery;
  readonly #schema: SirSnapshotSchema;

  public constructor(
    target: ScopedStructureTarget,
    readonly contextless: boolean,
    query: ScopedPostgresQuery,
    schema: SirSnapshotSchema,
  ) {
    this.#query = query;
    this.#schema = schema;

    this.snapshot = target.snapshot;
    this.#key = target.seal.snapshotKey;
    this.#pages = target.seal.verifierVersion >= 3;
    this.#directory = target.seal.verifierVersion === 5;
  }

  public async contexts(ids: readonly string[]): Promise<readonly Context[]> {
    const rows = await this.#query.batches<PayloadRow>(
      ids,
      (list) => sql`
      SELECT payload::text AS payload FROM sir_context
      WHERE snapshot_pk = ${this.#key} AND context_id IN (${list})`,
      true,
    );
    return rows.map(({ payload }) => this.#schema.context(payload));
  }

  public async records(ids: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const rows = await this.#query.batches<PayloadRow>(
      ids,
      (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND record_id IN (${list})`,
      true,
    );
    return this.#decodeRecords(rows);
  }

  public async associations(lookup: StructureAssociationLookup): Promise<readonly Association[]> {
    if (lookup.kinds.length === 0 || lookup.oppositeIds?.length === 0) return [];
    const endpoint = sql.identifier(lookup.direction === 'out' ? 'source_id' : 'target_id');
    const opposite = sql.identifier(lookup.direction === 'out' ? 'target_id' : 'source_id');
    const filter =
      lookup.oppositeIds === undefined
        ? sql.empty()
        : sql` AND ${opposite} IN (${this.#query.list([...new Set(lookup.oppositeIds)].sort())})`;
    const kinds = [...new Set(lookup.kinds)].sort();
    const rows = await this.#query.batches<{
      sourceId: string;
      targetId: string;
      kind: string;
    }>(lookup.endpointIds, (list) =>
      sql.join(
        kinds.map(
          (kind) => sql`
          SELECT kind, source_id AS "sourceId", target_id AS "targetId" FROM sir_association
          WHERE snapshot_pk = ${this.#key} AND ${endpoint} IN (${list}) AND kind = ${kind}${filter}`,
        ),
        sql` UNION ALL `,
      ),
    );
    // The verified seal already checks the association ID against its canonical tuple.
    // Reading the tuple alone lets both directional indexes cover the lookup.
    return rows.map(({ sourceId, targetId, kind }) => {
      const id = CanonicalIdentity.associationId(
        kind,
        CanonicalIdentity.decodeRecordId(sourceId),
        CanonicalIdentity.decodeRecordId(targetId),
      );
      return this.#schema.association({ id, sourceId, targetId, kind });
    });
  }

  public async orderedTargets({
    sourceId,
    kinds,
    after,
    limit,
  }: StructureTargetPage): Promise<readonly RecordId[]> {
    if (kinds.length === 0) return [];
    const position = after === undefined ? sql.empty() : sql` AND target_id > ${after}`;
    const buckets = sql.join(
      [...new Set(kinds)].sort().map(
        (kind) => sql`
      (SELECT target_id FROM sir_association
      WHERE snapshot_pk = ${this.#key} AND source_id = ${sourceId} AND kind = ${kind}${position}
      ORDER BY target_id LIMIT ${limit})`,
      ),
      sql` UNION ALL `,
    );
    const targets = await this.#query.rows<{ readonly id: string }>(
      sql`
      SELECT target_id AS id FROM (
        SELECT DISTINCT target_id FROM (${buckets}) targets ORDER BY target_id LIMIT ${limit}
      ) page ORDER BY target_id`,
      limit,
    );
    return targets.map(({ id }) => CanonicalIdentity.decodeRecordId(id));
  }

  public async roles(subjects: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        subjects,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'SemanticRoleClaim'
        AND narys_sir_index_json(payload)->>'subjectId' IN (${list})`,
      ),
    );
  }

  #indexed(
    list: SQL,
    relations: Parameters<typeof PostgresSirRows.scopedDirectory>[2],
    ...filters: SQL[]
  ): SQL {
    if (this.#directory) return PostgresSirRows.scopedDirectory(this.#key, list, relations);
    // Keep historical predicates on their original typed columns and indexes.
    return sql.join(
      filters.map(
        (filter) => sql`
      SELECT d.record_json AS payload
      FROM sir_record r CROSS JOIN LATERAL (
        SELECT record_json FROM sir_resolved_record
        WHERE snapshot_pk=${this.#key} AND record_id=r.record_id LIMIT 1
      ) d
      WHERE r.snapshot_pk=${this.#key} AND r.directory_position IS NULL AND ${filter}`,
      ),
      sql` UNION ALL `,
    );
  }

  public async callableRoots(owners: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(owners, (list) =>
        this.#indexed(list, ['root'], sql`owner_id IN (${list}) AND placement_kind = 'root'`),
      ),
    );
  }

  public async callSites(callers: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(callers, (list) =>
        this.#indexed(
          list,
          ['caller'],
          sql`kind = 'CallSite'
        AND narys_sir_index_json(payload)->>'callerId' IN (${list})`,
        ),
      ),
    );
  }

  /** Fetch only sites in this seal that apply a binding of the selected target. */
  public async incomingCalls(target: RecordId): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.rows<PayloadRow>(sql`
      SELECT site.record_json AS payload
      FROM sir_resolved_record site
      WHERE site.snapshot_pk = ${this.#key} AND site.kind = 'CallSite'
        AND EXISTS (
          SELECT 1 FROM sir_record binding
          WHERE binding.snapshot_pk = ${this.#key} AND binding.kind = 'TargetBinding'
            AND narys_sir_index_json(binding.payload)->>'callableId' = ${target}
            AND narys_sir_index_json(binding.payload)->>'referenceId' =
                narys_sir_index_json(site.payload)->>'targetReferenceId'
            AND (narys_sir_index_json(site.payload)->'applicableBindingIds')::jsonb ? binding.record_id
        )`),
    );
  }

  public async moduleReferences(modules: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        modules,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'WrittenModuleReference'
        AND narys_sir_index_json(payload)->>'moduleId' IN (${list})`,
      ),
    );
  }

  public async moduleResolutions(references: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        references,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'ModuleReferenceResolution'
        AND narys_sir_index_json(payload)->>'referenceId' IN (${list})`,
      ),
    );
  }

  public async componentUses(references: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        references,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'nextjs_app_router.ComponentUse'
        AND narys_sir_index_json(payload)->'extensions'->'nextjs_app_router.componentReference'->>0 IN (${list})`,
      ),
    );
  }

  public async authHandoffs(operations: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        operations,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'auth_backend_bridge.AuthHandoffAssessment'
        AND narys_sir_index_json(payload)->'extensions'->'auth_backend_bridge.assessedHttpOperation'->>0 IN (${list})`,
      ),
    );
  }

  public async sqlWriteRecords(
    lookup: SqlWriteLookup,
    ids: readonly RecordId[],
  ): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        ids,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND ${sqlWriteReference[lookup]} IN (${list})`,
      ),
    );
  }

  public async workflowDefinitions(): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.rows<PayloadRow>(sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'WorkflowDefinition'
    `),
    );
  }

  public async workflowEntries(workflowIds: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        workflowIds,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record WHERE snapshot_pk = ${this.#key}
        AND kind IN ('WorkflowStep', 'WorkflowTransition')
        AND narys_sir_index_json(payload)->>'workflowId' IN (${list})
    `,
      ),
    );
  }

  public async outboundRequests(calls: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        calls,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'frontend.OutboundHttpRequest'
        AND narys_sir_index_json(payload)->'extensions'->'frontend.requestCallSite'->>0 IN (${list})`,
      ),
    );
  }

  public async receiverAssessments(requests: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(
        requests,
        (list) => sql`
      SELECT record_json AS payload FROM sir_resolved_record
      WHERE snapshot_pk = ${this.#key} AND kind = 'frontend_backend_bridge.ReceiverAssessment'
        AND narys_sir_index_json(payload)->'extensions'->'frontend_backend_bridge.assessedRequest'->>0 IN (${list})`,
      ),
    );
  }

  public async guardOwners(guards: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(guards, (list) =>
        this.#indexed(
          list,
          ['guard'],
          sql`owner_id IS NOT NULL
        AND narys_sir_index_json(payload)->>'guardId' IN (${list})`,
        ),
      ),
    );
  }

  public async executableChildren(parents: readonly RecordId[]): Promise<readonly SirRecord[]> {
    return this.#decodeRecords(
      await this.#query.batches<PayloadRow>(parents, (list) =>
        this.#indexed(
          list,
          ['parent', 'region'],
          sql`parent_id IN (${list})`,
          sql`kind IN ('ControlPoint', 'BehaviorGroup')
        AND narys_sir_index_json(payload)->>'regionId' IN (${list})`,
        ),
      ),
    );
  }

  public async transitions(endpoints: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const rows = await this.#query.batches<PayloadRow>(endpoints, (list) =>
      this.#indexed(
        list,
        ['source', 'target'],
        sql`flow_source_id IN (${list})`,
        sql`flow_target_id IN (${list})`,
      ),
    );
    const records = this.#decodeRecords(rows);
    return [...new Map(records.map((record) => [record.id, record])).values()];
  }

  public async coverage(subjects: readonly RecordId[]): Promise<ReadableSirSnapshot['coverage']> {
    const entries = await this.#query.batches<SirCoverageRow>(
      subjects,
      (list) => sql`
      SELECT subject_id AS "subjectId", analysis, status FROM sir_coverage
      WHERE snapshot_pk = ${this.#key} AND subject_id IN (${list})`,
    );
    const gaps = await this.#query.batches<SirCoverageGapRow>(
      subjects,
      (list) => sql`
      SELECT subject_id AS "subjectId", analysis, gap_id AS "gapId" FROM sir_coverage_gap
      WHERE snapshot_pk = ${this.#key} AND subject_id IN (${list})`,
    );
    return PostgresSirRows.coverage(entries, gaps).map((entry) => this.#schema.coverage(entry));
  }

  public async provenance(
    lookup: StructureProvenanceLookup,
  ): Promise<ReadableSirSnapshot['provenance']> {
    const compact = await this.#query.batches<{ payload: string; run: string }>(
      lookup.subjectIds,
      (list) => sql`SELECT record_json AS payload,local_fact_run_v1 AS run FROM sir_resolved_record
        WHERE snapshot_pk = ${this.#key} AND record_id IN (${list}) AND local_fact_run_v1 IS NOT NULL`,
      true,
    );
    const support = new Map<string, FactProvenance['supports']>();
    const local: unknown[] = compact.flatMap(({ payload, run }) => {
      const record = this.#schema.record(payload, this.snapshot.schemaVersion);
      // Each local fact represents an assertion, one support and every evidence link.
      // Bound the product before schema validation walks the expanded support lists.
      const width = 2 + record.evidenceIds.length;
      this.#query.chargeExpansion(width);
      const generated = PostgresSirRows.localFacts(record, run, this.snapshot.schemaVersion);
      if (generated.length === 0) throw new StructureReadError('unavailable');
      if (this.#pages && generated[0]) support.set(record.id, generated[0].supports);
      this.#query.chargeExpansion((generated.length - 1) * width);
      for (const fact of generated) this.#query.chargeExpansionBytes(fact);
      return generated;
    });
    if (this.#pages) {
      const linked = await this.#query.batches<{
        subjectId: string;
        predicateIri: string;
        targetId: string;
      }>(lookup.subjectIds, (list) => PostgresSirRows.scopedReferences(this.#key, list));
      for (const row of linked) {
        const fact = PostgresSirRows.boundFact(row, support);
        const first = fact.supports[0];
        if (!first) throw new StructureReadError('unavailable');
        this.#query.chargeExpansion(2 + first.evidenceIds.length);
        this.#query.chargeExpansionBytes(fact);
        local.push(fact);
      }
    }
    const columns = sql`SELECT assertion_key AS key, kind, subject_id AS "subjectId",
      predicate_iri AS "predicateIri", object_json::text AS "objectJson", association_id AS "associationId"
      FROM sir_assertion WHERE snapshot_pk = ${this.#key}`;
    const facts = await this.#query.batches<SirAssertionRow>(
      lookup.subjectIds,
      (list) => sql`
      ${columns} AND subject_id IN (${list})`,
    );
    const associations = await this.#query.batches<SirAssertionRow>(
      lookup.associationIds,
      (list) => sql`
      ${columns} AND assertion_key IN (${list}) AND kind = 'association'`,
      true,
    );
    if (associations.length !== new Set(lookup.associationIds).size)
      throw new StructureReadError('unavailable');
    const assertions = [...facts, ...associations];
    if (assertions.length === 0 && !local.length) return { facts: [], associations: [], runs: [] };
    const keys = assertions.map(({ key }) => key);
    const supports = await this.#query.batches<SirSupportRow>(
      keys,
      (list) => sql`
      SELECT assertion_key AS assertion, support_key AS support, run_id AS "runId", context_id AS "contextId", basis
      FROM sir_assertion_support WHERE snapshot_pk = ${this.#key} AND assertion_key IN (${list})`,
    );
    const evidence = await this.#query.batches<SirSupportEvidenceRow>(
      keys,
      (list) => sql`
      SELECT assertion_key AS assertion, support_key AS support, evidence_id AS "evidenceId"
      FROM sir_support_evidence WHERE snapshot_pk = ${this.#key} AND assertion_key IN (${list})`,
    );
    const runIds = [
      ...new Set([...supports.map(({ runId }) => runId), ...compact.map(({ run }) => run)]),
    ];
    const runs = await this.#query.batches<PayloadRow>(
      runIds,
      (list) => sql`
      SELECT payload::text AS payload FROM sir_producer_run
      WHERE snapshot_pk = ${this.#key} AND run_id IN (${list})`,
      true,
    );
    if (runs.length !== runIds.length) throw new StructureReadError('unavailable');
    const payloads = runs.map(({ payload }) => {
      const run: unknown = JSON.parse(payload);
      return run;
    });
    return this.#schema.provenance(
      PostgresSirRows.provenance(payloads, assertions, supports, evidence, local),
    );
  }

  #decodeRecords(rows: readonly PayloadRow[]): readonly SirRecord[] {
    return rows.map(({ payload }) => this.#schema.record(payload, this.snapshot.schemaVersion));
  }
}
