import type Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { RecordId, SirRecord, Snapshot, SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  type PublicationTarget,
  StaleSnapshotPublication,
  WorkspaceModelHead,
} from '../../domain/workspace-model-head';
import type { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SqliteSirRows } from './sqlite-sir-rows';
import { SqliteComparisonIntervals } from './sqlite-comparison-intervals';

type SirTransaction = Pick<BetterSQLite3Database, 'get' | 'run'>;

interface HeadRow {
  readonly generation: number;
  readonly revision: string;
  readonly repository: string;
  readonly activatedGeneration: number;
  readonly activeId: string | null;
}

interface RestoredSnapshot {
  readonly key: number;
  readonly snapshot: ReadableSirSnapshot;
}

/** Publishes and reads immutable SIR in the existing workspace-scoped SQLite database. */
export class SqliteSirStore<Schema extends Record<string, unknown> = Record<string, never>> {
  private readonly rows: SqliteSirRows;
  private restored: (RestoredSnapshot & { readonly version: string }) | undefined;
  private sceneInserts = 0;

  constructor(
    private readonly db: BetterSQLite3Database<Schema> & { readonly $client: Database.Database },
    schema: SirSnapshotSchema,
  ) {
    this.rows = new SqliteSirRows(schema, db.$client);
  }

  /** Records the desired revision and a fresh generation for an authorized workspace. */
  request(workspaceId: string, origin: SourceOrigin): PublicationTarget {
    return this.db.transaction(
      (transaction) => {
        this.ensureRevision(transaction, workspaceId, origin);
        const previous = this.head(transaction, workspaceId);
        const target = previous.request(origin);
        transaction.run(sql`INSERT INTO sir_workspace_head (workspace_id, desired_revision_identifier, target_generation)
        VALUES (${workspaceId}, ${origin.revision}, ${target.generation}) ON CONFLICT (workspace_id) DO UPDATE
        SET desired_revision_identifier = excluded.desired_revision_identifier, target_generation = excluded.target_generation`);
        return target;
      },
      { behavior: 'immediate' },
    );
  }

  /** Reads the desired revision and generation without making a new publication request. */
  desired(workspaceId: string): PublicationTarget | undefined {
    const row = this.db.get<{
      revision: string;
      repository: string;
      generation: number;
    }>(sql`SELECT h.desired_revision_identifier AS revision, r.repository_identifier AS repository,
      h.target_generation AS generation FROM sir_workspace_head h JOIN sir_revision r
      ON r.workspace_id = h.workspace_id AND r.revision_identifier = h.desired_revision_identifier
      WHERE h.workspace_id = ${workspaceId}`);
    return row === undefined
      ? undefined
      : {
          workspaceId,
          generation: row.generation,
          origin: { repository: row.repository, revision: row.revision },
        };
  }

  /** Reuses a verified sealed snapshot when the tracked branch reaches its exact revision. */
  activate(target: PublicationTarget, id: SnapshotId): void {
    this.db.transaction(
      (tx) => {
        const row = tx.get<{ key: number; revision: string }>(sql`SELECT snapshot_pk AS key,
        revision_identifier AS revision FROM sir_snapshot WHERE workspace_id = ${target.workspaceId}
        AND snapshot_id = ${id} AND state = 'sealed' AND admission_mode = 'production'
        AND analysis_mode = 'repository-static'`);
        if (row === undefined || row.revision !== target.origin.revision)
          throw new StaleSnapshotPublication(target.workspaceId);
        this.head(tx, target.workspaceId).advance(target, id, target.origin);
        const result = tx.run(sql`UPDATE sir_workspace_head SET active_snapshot_pk = ${row.key},
        activated_generation = ${target.generation} WHERE workspace_id = ${target.workspaceId}
        AND target_generation = ${target.generation}`);
        if (result.changes !== 1) throw new StaleSnapshotPublication(target.workspaceId);
      },
      { behavior: 'immediate' },
    );
  }

  /** Seals an admitted comparison snapshot without moving the active workspace head. */
  retain(workspaceId: string, snapshot: SirSnapshot): void {
    const candidate = snapshot.serialize();
    const revision = snapshot.record(candidate.sourceRevisionId);
    if (revision?.kind !== 'SourceRevision' || candidate.analysisMode !== 'repository-static')
      throw new StaleSnapshotPublication(workspaceId);
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    this.db.transaction(
      (transaction) => {
        this.ensureRevision(transaction, workspaceId, origin);
        if (this.sealedKey(transaction, workspaceId, snapshot.serialize().snapshotId) === undefined)
          this.persist(transaction, { workspaceId, origin, generation: 1 }, candidate);
      },
      { behavior: 'immediate' },
    );
  }

  private ensureRevision(
    transaction: SirTransaction,
    workspaceId: string,
    origin: SourceOrigin,
  ): void {
    const workspace = transaction.get<{ repository: string }>(sql`
      SELECT repository_id AS repository FROM architecture_workspace WHERE id = ${workspaceId}`);
    if (workspace?.repository !== origin.repository)
      throw new StaleSnapshotPublication(workspaceId);
    transaction.run(sql`INSERT INTO sir_revision (workspace_id, revision_identifier, repository_identifier)
      VALUES (${workspaceId}, ${origin.revision}, ${origin.repository}) ON CONFLICT DO NOTHING`);
  }

  /** Seals an admitted snapshot and advances its still-current workspace generation in one transaction. */
  publish(target: PublicationTarget, snapshot: SirSnapshot): void {
    const candidate = snapshot.serialize();
    const revision = snapshot.record(candidate.sourceRevisionId);
    if (revision?.kind !== 'SourceRevision' || candidate.analysisMode !== 'repository-static') {
      throw new StaleSnapshotPublication(target.workspaceId);
    }
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    this.db.transaction(
      (transaction) => {
        const head = this.head(transaction, target.workspaceId);
        const prior = head.snapshot();
        const activated = head.advance(target, candidate.snapshotId, origin);
        const key = this.sealedKey(transaction, target.workspaceId, candidate.snapshotId);
        const snapshotKey = key ?? this.persist(transaction, target, candidate);
        if (key !== undefined && prior === candidate.snapshotId) {
          const head = transaction.get<{
            activated: number;
          }>(sql`SELECT activated_generation AS activated
          FROM sir_workspace_head WHERE workspace_id = ${target.workspaceId}`);
          if (head?.activated === activated.generation) return;
        }
        const result = transaction.run(sql`UPDATE sir_workspace_head
        SET active_snapshot_pk = ${snapshotKey}, activated_generation = ${activated.generation}
        WHERE workspace_id = ${target.workspaceId} AND target_generation = ${target.generation}`);
        if (result.changes !== 1) throw new StaleSnapshotPublication(target.workspaceId);
      },
      { behavior: 'immediate' },
    );
  }

  /** Returns the current sealed, production snapshot for an already authorized workspace. */
  active(workspaceId: string): ReadableSirSnapshot | undefined {
    return this.restore(
      (transaction) =>
        transaction.get<{ key: number }>(sql`SELECT s.snapshot_pk AS key
        FROM sir_workspace_head h JOIN sir_snapshot s ON s.snapshot_pk = h.active_snapshot_pk
        WHERE s.workspace_id = ${workspaceId} AND h.workspace_id = ${workspaceId}
        AND s.state = 'sealed' AND s.admission_mode = 'production'`)?.key,
    );
  }

  /** Resolves the Files revision from the sealed scene snapshot or the accepted initial commit. */
  filesRevision(workspaceId: string, repository: string, snapshotId?: string): string | undefined {
    const row =
      snapshotId === undefined
        ? this.db.get<{ revision: string | null }>(sql`
        SELECT coalesce(s.revision_identifier, w.initial_revision) AS revision
        FROM architecture_workspace w
        LEFT JOIN sir_workspace_head h ON h.workspace_id = w.id
        LEFT JOIN sir_snapshot s ON s.snapshot_pk = h.active_snapshot_pk AND s.workspace_id = w.id
          AND s.state = 'sealed' AND s.admission_mode = 'production'
        WHERE w.id = ${workspaceId} AND w.repository_id = ${repository} AND w.selected_path = '.'`)
        : this.db.get<{ revision: string }>(sql`
        SELECT s.revision_identifier AS revision FROM sir_snapshot s
        JOIN sir_revision r ON r.workspace_id = s.workspace_id
          AND r.revision_identifier = s.revision_identifier
        WHERE s.workspace_id = ${workspaceId} AND r.repository_identifier = ${repository}
          AND s.snapshot_id = ${snapshotId} AND s.state = 'sealed' AND s.admission_mode = 'production'`);
    return row?.revision ?? undefined;
  }

  /** Reports the initial canonical job state for the authorized repository target. */
  initialStatus(workspaceId: string, repositoryId: string): 'queued' | 'failed' | undefined {
    const row = this.db.get<{ state: 'queued' | 'failed' | 'complete' | null }>(sql`
      SELECT CASE WHEN j.state = 'complete' AND json_extract(j.outcome_json, '$.eligibility') = 'withheld'
        THEN 'failed' ELSE j.state END AS state FROM architecture_workspace w
      LEFT JOIN sir_worker_job j ON j.workspace_id = w.id AND j.revision_identifier = w.initial_revision
      WHERE w.id = ${workspaceId} AND w.repository_id = ${repositoryId} AND w.selected_path = '.'`);
    return row?.state === 'complete' || row === undefined ? undefined : (row.state ?? 'queued');
  }

  /** Returns canonical comparisons for currently visible verified integration intervals. */
  comparisons(workspaceId: string): unknown {
    return this.db
      .all<{ integrationId: string; result: string }>(
        sql`
      SELECT c.integration_id AS integrationId, c.result_json AS result FROM sir_comparison c
      JOIN (${SqliteComparisonIntervals.forWorkspace(workspaceId)}) i
        ON i.workspace_id = c.workspace_id AND i.id = c.integration_id
      JOIN sir_snapshot b ON b.workspace_id = i.workspace_id
        AND b.snapshot_id = c.baseline_snapshot_id AND b.revision_identifier = i.baseline
      JOIN sir_snapshot t ON t.workspace_id = i.workspace_id
        AND t.snapshot_id = c.target_snapshot_id AND t.revision_identifier = i.target
      ORDER BY i.committed_at DESC, i.id`,
      )
      .map(({ integrationId, result }) => ({
        integrationId,
        comparison: JSON.parse(result) as unknown,
      }));
  }

  /** Reads a caller-pinned production snapshot inside the authorized workspace. */
  find(workspaceId: string, id: SnapshotId): ReadableSirSnapshot | undefined {
    return this.restore((transaction) => this.sealedKey(transaction, workspaceId, id));
  }

  /** Reads one canonical record using the snapshot and record keys, without loading the graph. */
  record(workspaceId: string, id: SnapshotId, recordId: RecordId): SirRecord | undefined {
    return this.db.transaction((transaction) => {
      const key = this.sealedKey(transaction, workspaceId, id);
      return key === undefined ? undefined : this.rows.record(transaction, key, recordId);
    });
  }

  /** Binds a server-materialized scene to the immutable request used to produce it. */
  rememberScene(workspaceId: string, id: SnapshotId, sceneId: string, request: object): void {
    const inserted = this.db.transaction(
      (transaction) => {
        const key = this.sealedKey(transaction, workspaceId, id);
        if (key === undefined)
          throw new SirIntegrityError(id, 'Unable to bind a scene to the requested snapshot');
        return transaction.run(sql`INSERT INTO sir_scene_request (snapshot_pk, scene_id, request_json)
        VALUES (${key}, ${sceneId}, ${JSON.stringify(request)}) ON CONFLICT DO NOTHING`).changes;
      },
      { behavior: 'immediate' },
    );
    if (!this.db.$client.inTransaction) this.sceneInserts += inserted;
  }

  /** Retrieves the request that an authorized workspace used to generate a selected scene. */
  sceneRequest(workspaceId: string, id: SnapshotId, sceneId: string): unknown {
    const row = this.db.get<{ requestJson: string }>(sql`SELECT r.request_json AS requestJson
      FROM sir_scene_request r JOIN sir_snapshot s ON s.snapshot_pk = r.snapshot_pk
      WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${id} AND s.state = 'sealed'
      AND s.admission_mode = 'production' AND r.scene_id = ${sceneId}`);
    if (row === undefined) return undefined;
    return JSON.parse(row.requestJson) as unknown;
  }

  private restore(selectKey: (transaction: SirTransaction) => number | undefined) {
    // Keep verified rows only across committed reads on this connection.
    const version = this.db.$client.inTransaction ? undefined : this.readVersion();
    const selected = this.readSelection(selectKey, version);
    if (selected === undefined) return undefined;
    if (version !== undefined && version === this.readVersion()) {
      this.restored ??= { ...selected, version };
      return selected.snapshot;
    }
    const reused = selected === this.restored;
    this.restored = undefined;
    return reused ? this.readSelection(selectKey)?.snapshot : selected.snapshot;
  }

  private readSelection(
    selectKey: (transaction: SirTransaction) => number | undefined,
    version?: string,
  ): RestoredSnapshot | undefined {
    return this.db.transaction((transaction) => {
      const key = selectKey(transaction);
      if (key === undefined) return undefined;
      if (this.restored?.key === key && this.restored.version === version) return this.restored;
      this.restored = undefined;
      return { key, snapshot: CanonicalIdentity.freeze(this.rows.read(transaction, key)) };
    });
  }

  private readVersion(): string | undefined {
    // Scene inserts are the only local writes excluded from invalidation.
    const version = this.db.get<{ data: number; schema: number; changes: number }>(sql`
      SELECT data_version AS data, schema_version AS schema, total_changes() AS changes
      FROM pragma_data_version(), pragma_schema_version()`);
    return version === undefined
      ? undefined
      : CanonicalIdentity.tuple([
          version.data,
          version.schema,
          version.changes - this.sceneInserts,
        ]);
  }

  private persist(
    transaction: Pick<BetterSQLite3Database, 'run' | 'get' | 'all'>,
    target: PublicationTarget,
    snapshot: Snapshot,
  ): number {
    const now = Date.now();
    // The operation accepts only a production admission aggregate. Its reviewed pins and digest
    // bind the receipt to the exact candidate rather than to an independently editable status.
    const receipt = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize({ snapshotId: snapshot.snapshotId, ontology: snapshot.ontology }),
    );
    const header = transaction.get<{ key: number }>(sql`INSERT INTO sir_snapshot
      (workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode,
      ontology_json, admission_mode, admission_receipt_digest, build_fence, created_at)
      VALUES (${target.workspaceId}, ${snapshot.snapshotId}, ${target.origin.revision}, ${snapshot.sourceRevisionId},
        ${snapshot.schemaVersion}, ${snapshot.analysisMode}, ${CanonicalIdentity.serialize(snapshot.ontology)},
        'production', ${receipt}, ${target.generation}, ${now}) RETURNING snapshot_pk AS key`);
    if (header === undefined)
      throw new SirIntegrityError(snapshot.snapshotId, 'Snapshot header was not created');
    const { key } = header;
    this.rows.write(transaction, key, snapshot);
    this.rows.read(transaction, key);
    const sealed =
      transaction.run(sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = ${now}, write_epoch = 1
      WHERE snapshot_pk = ${key} AND state = 'building' AND build_fence = ${target.generation} AND write_epoch = 0`);
    if (sealed.changes !== 1) throw new StaleSnapshotPublication(target.workspaceId);
    return key;
  }

  private head(transaction: SirTransaction, workspaceId: string): WorkspaceModelHead {
    const row = transaction.get<HeadRow>(sql`SELECT h.target_generation AS generation,
      v.revision_identifier AS revision, v.repository_identifier AS repository,
      h.activated_generation AS activatedGeneration, s.snapshot_id AS activeId
      FROM sir_workspace_head h JOIN sir_revision v ON v.workspace_id = h.workspace_id
        AND v.revision_identifier = h.desired_revision_identifier
      LEFT JOIN sir_snapshot s ON s.workspace_id = h.workspace_id AND s.snapshot_pk = h.active_snapshot_pk
      WHERE h.workspace_id = ${workspaceId}`);
    if (row === undefined) return WorkspaceModelHead.open(workspaceId);
    const target = {
      workspaceId,
      origin: { repository: row.repository, revision: row.revision },
      generation: row.generation,
    };
    if (row.activeId === null) return WorkspaceModelHead.restore(target);
    return WorkspaceModelHead.restore(target, {
      snapshotId: CanonicalIdentity.decodeSnapshotId(row.activeId),
      generation: row.activatedGeneration,
    });
  }

  private sealedKey(
    transaction: SirTransaction,
    workspaceId: string,
    id: SnapshotId,
  ): number | undefined {
    return transaction.get<{
      key: number;
    }>(sql`SELECT snapshot_pk AS key FROM sir_snapshot WHERE workspace_id = ${workspaceId}
      AND snapshot_id = ${id} AND state = 'sealed' AND admission_mode = 'production'`)?.key;
  }
}
