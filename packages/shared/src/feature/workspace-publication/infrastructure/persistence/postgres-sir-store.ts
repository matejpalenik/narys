import { sql } from 'drizzle-orm';
import type { RecordId, SirRecord, SnapshotId } from '@narys/semantic-model';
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
import {
  PostgresDatabase,
  type NarysDatabase,
  type NarysTransaction,
} from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresSirPages } from './postgres-sir-pages';
import { PostgresSirRows } from './postgres-sir-rows';
import { PostgresComparisonIntervals } from './postgres-comparison-intervals';
import { PostgresSirSealVerification } from './postgres-sir-seal-verification';
import type { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

type HeadRow = {
  readonly generation: number;
  readonly revision: string;
  readonly repository: string;
  readonly activatedGeneration: number;
  readonly activeId: string | null;
};

interface RestoredSnapshot {
  readonly key: string;
  readonly headerVersion: string;
  readonly payloadVersion: string;
  readonly snapshot: ReadableSirSnapshot;
}

/** Publishes and reads immutable SIR in the workspace-scoped PostgreSQL database. */
export class PostgresSirStore {
  readonly #rows: PostgresSirRows;
  readonly #verification: PostgresSirSealVerification;
  #restored: RestoredSnapshot | undefined;
  readonly #db: NarysDatabase;

  public constructor(db: NarysDatabase, schema: SirSnapshotSchema) {
    this.#db = db;

    this.#rows = new PostgresSirRows(schema);
    this.#verification = new PostgresSirSealVerification(this.#rows);
  }

  /** Records the desired revision and a fresh generation for an authorized workspace. */
  public request(
    workspaceId: string,
    origin: SourceOrigin,
    tx?: NarysTransaction,
  ): Promise<PublicationTarget> {
    return this.#write(workspaceId, tx, async (transaction) => {
      await this.#ensureRevision(transaction, workspaceId, origin);
      const previous = await this.#head(transaction, workspaceId);
      const target = previous.request(origin);
      await transaction.execute(sql`INSERT INTO sir_workspace_head (workspace_id, desired_revision_identifier, target_generation)
        VALUES (${workspaceId}, ${origin.revision}, ${target.generation}) ON CONFLICT (workspace_id) DO UPDATE
        SET desired_revision_identifier = excluded.desired_revision_identifier, target_generation = excluded.target_generation`);
      return target;
    });
  }

  /** Reads the desired revision and generation without making a new publication request. */
  public async desired(
    workspaceId: string,
    tx?: NarysTransaction,
  ): Promise<PublicationTarget | undefined> {
    const row = await PostgresQuery.first<{
      revision: string;
      repository: string;
      generation: number;
    }>(
      tx ?? this.#db,
      sql`SELECT h.desired_revision_identifier AS revision, r.repository_identifier AS repository,
      h.target_generation::float8 AS generation FROM sir_workspace_head h JOIN sir_revision r
      ON r.workspace_id = h.workspace_id AND r.revision_identifier = h.desired_revision_identifier
      WHERE h.workspace_id = ${workspaceId}`,
    );
    return row === undefined
      ? undefined
      : {
          workspaceId,
          generation: row.generation,
          origin: { repository: row.repository, revision: row.revision },
        };
  }

  /** Reuses a verified sealed snapshot when the tracked branch reaches its exact revision. */
  public activate(
    target: PublicationTarget,
    id: SnapshotId,
    transaction?: NarysTransaction,
  ): Promise<void> {
    return this.#write(target.workspaceId, transaction, async (tx) => {
      const row = await PostgresQuery.first<{ key: string; revision: string; storage: number }>(
        tx,
        sql`SELECT snapshot_pk AS key,storage_version AS storage,
        revision_identifier AS revision FROM sir_snapshot WHERE workspace_id = ${target.workspaceId}
        AND snapshot_id = ${id} AND state = 'sealed' AND admission_mode = 'production'
        AND analysis_mode = 'repository-static'`,
      );
      if (row === undefined || row.revision !== target.origin.revision)
        throw new StaleSnapshotPublication(target.workspaceId);
      if (row.storage === 2) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${row.key}::bigint)`);
        const current = await PostgresSirSealVerification.current(tx, target.workspaceId, id);
        if (current?.snapshotKey !== row.key)
          throw new StaleSnapshotPublication(target.workspaceId);
      }
      (await this.#head(tx, target.workspaceId)).advance(target, id, target.origin);
      const result =
        await tx.execute(sql`UPDATE sir_workspace_head SET active_snapshot_pk = ${row.key},
        activated_generation = ${target.generation} WHERE workspace_id = ${target.workspaceId}
        AND target_generation = ${target.generation}`);
      if (result.rowCount !== 1) throw new StaleSnapshotPublication(target.workspaceId);
    });
  }

  /** Seals an admitted comparison snapshot without moving the active workspace head. */
  public async retain(
    workspaceId: string,
    snapshot: SirSnapshot,
    tx?: NarysTransaction,
    retained?: RetainedSourceEvidence,
    onProgress?: () => Promise<void>,
  ): Promise<void> {
    const candidate = snapshot.serialize();
    const revision = snapshot.record(candidate.sourceRevisionId);
    if (
      revision?.kind !== RecordKinds.SourceRevision ||
      candidate.analysisMode !== 'repository-static'
    )
      throw new StaleSnapshotPublication(workspaceId);
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    await this.#write(workspaceId, tx, async (transaction) => {
      await this.#ensureRevision(transaction, workspaceId, origin);
      const key = await this.#sealedKey(transaction, workspaceId, candidate.snapshotId);
      if (key === undefined) {
        await this.#persist(
          transaction,
          { workspaceId, origin, generation: 1 },
          snapshot,
          retained,
          onProgress,
        );
      } else {
        await this.#verifyReusedSeal(transaction, workspaceId, key, snapshot);
      }
    });
  }

  async #ensureRevision(
    transaction: NarysTransaction,
    workspaceId: string,
    origin: SourceOrigin,
  ): Promise<void> {
    const workspace = await PostgresQuery.first<{ repository: string }>(
      transaction,
      sql`
      SELECT repository_id AS repository FROM architecture_workspace WHERE id = ${workspaceId}`,
    );
    if (workspace?.repository !== origin.repository)
      throw new StaleSnapshotPublication(workspaceId);
    await transaction.execute(sql`INSERT INTO sir_revision (workspace_id, revision_identifier, repository_identifier)
      VALUES (${workspaceId}, ${origin.revision}, ${origin.repository}) ON CONFLICT DO NOTHING`);
  }

  /** Seals an admitted snapshot and advances its still-current workspace generation in one transaction. */
  public async publish(
    target: PublicationTarget,
    snapshot: SirSnapshot,
    tx?: NarysTransaction,
    retained?: RetainedSourceEvidence,
    onProgress?: () => Promise<void>,
  ): Promise<void> {
    const candidate = snapshot.serialize();
    const revision = snapshot.record(candidate.sourceRevisionId);
    if (
      revision?.kind !== RecordKinds.SourceRevision ||
      candidate.analysisMode !== 'repository-static'
    ) {
      throw new StaleSnapshotPublication(target.workspaceId);
    }
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    await this.#write(target.workspaceId, tx, async (transaction) => {
      const head = await this.#head(transaction, target.workspaceId);
      const prior = head.snapshot();
      const activated = head.advance(target, candidate.snapshotId, origin);
      const key = await this.#sealedKey(transaction, target.workspaceId, candidate.snapshotId);
      const snapshotKey =
        key ?? (await this.#persist(transaction, target, snapshot, retained, onProgress));
      if (key !== undefined)
        await this.#verifyReusedSeal(transaction, target.workspaceId, key, snapshot);
      if (key !== undefined && prior === candidate.snapshotId) {
        const head = await PostgresQuery.first<{
          activated: number;
        }>(
          transaction,
          sql`SELECT activated_generation::float8 AS activated
          FROM sir_workspace_head WHERE workspace_id = ${target.workspaceId}`,
        );
        if (head?.activated === activated.generation) return;
      }
      const result = await transaction.execute(sql`UPDATE sir_workspace_head
        SET active_snapshot_pk = ${snapshotKey}, activated_generation = ${activated.generation}
        WHERE workspace_id = ${target.workspaceId} AND target_generation = ${target.generation}`);
      if (result.rowCount !== 1) throw new StaleSnapshotPublication(target.workspaceId);
    });
  }

  /** Returns the current sealed, production snapshot for an already authorized workspace. */
  public active(workspaceId: string): Promise<ReadableSirSnapshot | undefined> {
    return this.#restore(
      async (transaction) =>
        (
          await PostgresQuery.first<{ key: string }>(
            transaction,
            sql`SELECT s.snapshot_pk AS key
        FROM sir_workspace_head h JOIN sir_snapshot s ON s.snapshot_pk = h.active_snapshot_pk
        WHERE s.workspace_id = ${workspaceId} AND h.workspace_id = ${workspaceId}
        AND s.state = 'sealed' AND s.admission_mode = 'production'`,
          )
        )?.key,
    );
  }

  /** Resolves the Files revision from the sealed scene snapshot or the accepted initial commit. */
  public async filesRevision(
    workspaceId: string,
    repository: string,
    snapshotId?: string,
  ): Promise<string | undefined> {
    const row =
      snapshotId === undefined
        ? await PostgresQuery.first<{ revision: string | null }>(
            this.#db,
            sql`
        SELECT coalesce(s.revision_identifier, w.initial_revision) AS revision
        FROM architecture_workspace w
        LEFT JOIN sir_workspace_head h ON h.workspace_id = w.id
        LEFT JOIN sir_snapshot s ON s.snapshot_pk = h.active_snapshot_pk AND s.workspace_id = w.id
          AND s.state = 'sealed' AND s.admission_mode = 'production'
        WHERE w.id = ${workspaceId} AND w.repository_id = ${repository} AND w.selected_path = '.'`,
          )
        : await PostgresQuery.first<{ revision: string }>(
            this.#db,
            sql`
        SELECT s.revision_identifier AS revision FROM sir_snapshot s
        JOIN sir_revision r ON r.workspace_id = s.workspace_id
          AND r.revision_identifier = s.revision_identifier
        WHERE s.workspace_id = ${workspaceId} AND r.repository_identifier = ${repository}
          AND s.snapshot_id = ${snapshotId} AND s.state = 'sealed' AND s.admission_mode = 'production'`,
          );
    return row?.revision ?? undefined;
  }

  /** Reports the initial canonical job state for the authorized repository target. */
  public async initialStatus(
    workspaceId: string,
    repositoryId: string,
  ): Promise<'queued' | 'failed' | undefined> {
    const row = await PostgresQuery.first<{ state: 'queued' | 'failed' | 'complete' | null }>(
      this.#db,
      sql`
      SELECT CASE WHEN j.state = 'complete' AND j.outcome_json->>'eligibility' = 'withheld'
        THEN 'failed' ELSE j.state END AS state FROM architecture_workspace w
      LEFT JOIN sir_worker_job j ON j.workspace_id = w.id AND j.revision_identifier = w.initial_revision
      WHERE w.id = ${workspaceId} AND w.repository_id = ${repositoryId} AND w.selected_path = '.'`,
    );
    return row?.state === 'complete' || row === undefined ? undefined : (row.state ?? 'queued');
  }

  /** Returns canonical comparisons for currently visible verified integration intervals. */
  public async comparisons(workspaceId: string): Promise<unknown> {
    const rows = await PostgresQuery.rows<{ integrationId: string; result: unknown }>(
      this.#db,
      sql`
      SELECT c.integration_id AS "integrationId", c.result_json AS result FROM sir_comparison c
      JOIN (${PostgresComparisonIntervals.forWorkspace(workspaceId)}) i
        ON i.workspace_id = c.workspace_id AND i.id = c.integration_id
      JOIN sir_snapshot b ON b.workspace_id = i.workspace_id
        AND b.snapshot_id = c.baseline_snapshot_id AND b.revision_identifier = i.baseline
        AND b.state = 'sealed' AND b.admission_mode = 'production'
      JOIN sir_snapshot t ON t.workspace_id = i.workspace_id
        AND t.snapshot_id = c.target_snapshot_id AND t.revision_identifier = i.target
        AND t.state = 'sealed' AND t.admission_mode = 'production'
      WHERE NOT EXISTS (
        SELECT 1 FROM sir_record dependency WHERE dependency.kind = 'SourceRevision' AND (
          (dependency.snapshot_pk = b.snapshot_pk AND dependency.record_id <> b.source_revision_id)
          OR (dependency.snapshot_pk = t.snapshot_pk AND dependency.record_id <> t.source_revision_id)
        )
      )
      ORDER BY i.committed_at COLLATE "C" DESC, i.id COLLATE "C"`,
    );
    return rows.map(({ integrationId, result }) => ({ integrationId, comparison: result }));
  }

  /** Reads a caller-pinned production snapshot inside the authorized workspace. */
  public find(workspaceId: string, id: SnapshotId): Promise<ReadableSirSnapshot | undefined> {
    return this.#restore((transaction) => this.#sealedKey(transaction, workspaceId, id));
  }

  /** Reads one canonical record using the snapshot and record keys, without loading the graph. */
  public record(
    workspaceId: string,
    id: SnapshotId,
    recordId: RecordId,
  ): Promise<SirRecord | undefined> {
    return PostgresDatabase.transaction(this.#db, async (transaction) => {
      const key = await this.#sealedKey(transaction, workspaceId, id);
      return key === undefined ? undefined : this.#rows.record(transaction, key, recordId);
    });
  }

  /** Binds a server-materialized scene to the immutable request used to produce it. */
  public async rememberScene(
    workspaceId: string,
    id: SnapshotId,
    sceneId: string,
    request: object,
  ): Promise<void> {
    const key = await this.#sealedKey(this.#db, workspaceId, id);
    if (key === undefined)
      throw new SirIntegrityError(id, 'Unable to bind a scene to the requested snapshot');
    await this.#db.execute(sql`INSERT INTO sir_scene_request (snapshot_pk, scene_id, request_json)
      VALUES (${key}, ${sceneId}, ${JSON.stringify(request)}) ON CONFLICT DO NOTHING`);
  }

  /** Retrieves the request that an authorized workspace used to generate a selected scene. */
  public async sceneRequest(
    workspaceId: string,
    id: SnapshotId,
    sceneId: string,
  ): Promise<unknown> {
    const row = await PostgresQuery.first<{ request: unknown }>(
      this.#db,
      sql`
      SELECT r.request_json AS request FROM sir_scene_request r JOIN sir_snapshot s ON s.snapshot_pk = r.snapshot_pk
      WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${id} AND s.state = 'sealed'
      AND s.admission_mode = 'production' AND r.scene_id = ${sceneId}`,
    );
    return row?.request;
  }

  async #restore(
    selectKey: (transaction: NarysTransaction) => Promise<string | undefined>,
  ): Promise<ReadableSirSnapshot | undefined> {
    const restored = await PostgresDatabase.transaction(
      this.#db,
      async (tx) => {
        const key = await selectKey(tx);
        if (key === undefined) return undefined;
        const versions = await PostgresQuery.first<{
          headerVersion: string;
          payloadVersion: string;
        }>(
          tx,
          sql`
        SELECT s.xmin::text AS "headerVersion", coalesce(v.version, 0)::text AS "payloadVersion"
        FROM sir_snapshot s LEFT JOIN sir_snapshot_payload_version v ON v.snapshot_pk = s.snapshot_pk
        WHERE s.snapshot_pk = ${key}`,
        );
        if (versions === undefined) return undefined;
        if (
          this.#restored?.key === key &&
          this.#restored.headerVersion === versions.headerVersion &&
          this.#restored.payloadVersion === versions.payloadVersion
        )
          return this.#restored;
        return {
          key,
          ...versions,
          snapshot: await this.#rows.read(tx, key),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    if (restored !== undefined) this.#restored = restored;
    return restored?.snapshot;
  }

  #write<Result>(
    workspaceId: string,
    existing: NarysTransaction | undefined,
    operation: (transaction: NarysTransaction) => Promise<Result>,
  ): Promise<Result> {
    // The job writer already owns this workspace lock and must commit on the same connection.
    if (existing !== undefined) return operation(existing);
    return PostgresDatabase.transaction(this.#db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, workspaceId);
      return operation(tx);
    });
  }

  async #persist(
    transaction: NarysTransaction,
    target: PublicationTarget,
    admitted: SirSnapshot,
    retained?: RetainedSourceEvidence,
    onProgress?: () => Promise<void>,
  ): Promise<string> {
    const now = Date.now();
    const snapshot = admitted.serialize();
    // The operation accepts only a production admission aggregate. Its reviewed pins and digest
    // bind the receipt to the exact candidate rather than to an independently editable status.
    const receipt = PostgresSirSealVerification.receipt(snapshot);
    const incremental = admitted.nativeId !== undefined;
    const header = await PostgresQuery.first<{ key: string }>(
      transaction,
      sql`INSERT INTO sir_snapshot
      (workspace_id, snapshot_id, revision_identifier, source_revision_id, schema_version, analysis_mode,
      ontology_json, admission_mode, admission_receipt_digest, build_fence, created_at,storage_version,record_version)
      VALUES (${target.workspaceId}, ${snapshot.snapshotId}, ${target.origin.revision}, ${snapshot.sourceRevisionId},
        ${snapshot.schemaVersion}, ${snapshot.analysisMode}, ${CanonicalIdentity.serialize(snapshot.ontology)},
        'production', ${receipt}, ${target.generation}, ${now},${incremental ? 2 : 1},${incremental ? 3 : 1}) RETURNING snapshot_pk AS key`,
    );
    if (header === undefined)
      throw new SirIntegrityError(snapshot.snapshotId, 'Snapshot header was not created');
    const { key } = header;
    const pages = incremental ? new PostgresSirPages(target.workspaceId, key, snapshot) : undefined;
    await this.#rows.write(transaction, key, snapshot, 'local-v1', onProgress, pages);
    if (retained !== undefined) {
      if (retained.snapshotId !== snapshot.snapshotId)
        throw new SirIntegrityError(
          snapshot.snapshotId,
          'Retained evidence identifies a different snapshot',
        );
      const entries = retained.entries();
      for (let offset = 0; offset < entries.length; offset += 1024) {
        const rows = entries
          .slice(offset, offset + 1024)
          .map(({ spanId, revisionId, origin, span, excerptSha256, bytes }) => {
            if (CanonicalIdentity.sha256(bytes) !== excerptSha256)
              throw new SirIntegrityError(
                snapshot.snapshotId,
                'Staged source bytes changed before publication',
              );
            const {
              path,
              fileSha256,
              startByte,
              endByteExclusive,
              startLine,
              endLine,
              startColumn,
              endColumn,
            } = span;
            const location = JSON.stringify({
              origin,
              span: {
                path,
                fileSha256,
                startByte,
                endByteExclusive,
                startLine,
                endLine,
                startColumn,
                endColumn,
              },
            });
            return { span: spanId, revision: revisionId, location, digest: excerptSha256, bytes };
          });
        if (pages) await pages.writeBlocks(transaction, rows);
        await PostgresQuery.insertRows(
          transaction,
          sql`INSERT INTO sir_retained_excerpt
          (snapshot_pk, span_id, revision_id, location_json, excerpt_sha256, bytes,block_workspace_id)`,
          rows.map(({ span, revision, location, digest, bytes }) => [
            key,
            span,
            revision,
            location,
            digest,
            pages ? null : '\\x' + Buffer.from(bytes).toString('hex'),
            pages ? target.workspaceId : null,
          ]),
        );
      }
    }
    await onProgress?.();
    const sealed =
      await transaction.execute(sql`UPDATE sir_snapshot SET state = 'sealed', sealed_at = ${now}, write_epoch = 1
      WHERE snapshot_pk = ${key} AND state = 'building' AND build_fence = ${target.generation} AND write_epoch = 0`);
    if (sealed.rowCount !== 1) throw new StaleSnapshotPublication(target.workspaceId);
    await this.#verification.verifyAndStamp(
      transaction,
      {
        workspaceId: target.workspaceId,
        snapshotKey: key,
        snapshotId: snapshot.snapshotId,
        authority: { kind: 'fresh-admission', snapshot: admitted },
      },
      pages,
    );
    return key;
  }

  async #verifyReusedSeal(
    transaction: NarysTransaction,
    workspaceId: string,
    key: string,
    snapshot: SirSnapshot,
  ): Promise<void> {
    const { snapshotId } = snapshot.serialize();
    await transaction.execute(sql`SELECT pg_advisory_xact_lock_shared(${key}::bigint)`);
    if (
      (await PostgresSirSealVerification.current(transaction, workspaceId, snapshotId)) !==
      undefined
    )
      return;
    await this.#verification.verifyAndStamp(transaction, {
      workspaceId,
      snapshotKey: key,
      snapshotId,
      authority: { kind: 'fresh-admission', snapshot },
    });
  }

  async #head(transaction: NarysTransaction, workspaceId: string): Promise<WorkspaceModelHead> {
    const row = await PostgresQuery.first<HeadRow>(
      transaction,
      sql`SELECT h.target_generation::float8 AS generation,
      v.revision_identifier AS revision, v.repository_identifier AS repository,
      h.activated_generation::float8 AS "activatedGeneration", s.snapshot_id AS "activeId"
      FROM sir_workspace_head h JOIN sir_revision v ON v.workspace_id = h.workspace_id
        AND v.revision_identifier = h.desired_revision_identifier
      LEFT JOIN sir_snapshot s ON s.workspace_id = h.workspace_id AND s.snapshot_pk = h.active_snapshot_pk
      WHERE h.workspace_id = ${workspaceId}`,
    );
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

  async #sealedKey(
    transaction: Pick<NarysDatabase, 'execute'>,
    workspaceId: string,
    id: SnapshotId,
  ): Promise<string | undefined> {
    return (
      await PostgresQuery.first<{ key: string }>(
        transaction,
        sql`SELECT snapshot_pk AS key FROM sir_snapshot WHERE workspace_id = ${workspaceId}
      AND snapshot_id = ${id} AND state = 'sealed' AND admission_mode = 'production'`,
      )
    )?.key;
  }
}
