import { CanonicalIntegrationPartitions } from '@narys/shared/architecture/infrastructure/stores/canonical-integration-partitions';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  PostgresDatabase,
  type NarysDatabase,
  type NarysTransaction,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { z } from 'zod';
import type { SnapshotId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  type CanonicalAnalysisJobs,
  type CanonicalJobEvidence,
  type CanonicalJobOutcome,
  FirstMapEligibility,
  type SirJob,
} from '../../application/canonical-analysis-jobs';
import { ExtractionPhase, type ExtractionRun } from '../../domain/extraction-run';
import { RevisionComparison, type RevisionComparisonInput } from '../../domain/revision-comparison';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  type BranchIntervalCoverage,
  WorkspaceModelHead,
} from '@narys/shared/workspace-publication/domain/workspace-model-head';
import type { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { PostgresComparisonIntervals } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-comparison-intervals';

/** The accepted initial branch and repository associated with this workspace. */
export interface SirJobTarget {
  readonly id: string;
  readonly repository: string;
  readonly revision: string;
}

const leaseDurationMs = 10 * 60 * 1000;
const declarationsSchema = z.strictObject({
  snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/),
  repository: z.string().min(1),
  completeness: z.enum(['complete', 'partial']),
  records: z.array(
    z.strictObject({
      id: z.string().regex(/^urn:narys:sir:record:[a-f0-9]{64}$/),
      path: z.string().min(1),
      startByte: z.number().int().nonnegative(),
      symbol: z.string().min(1),
      signature: z.string().min(1),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
});

/** Durable work for the one canonical extraction per workspace and revision. */
export class PostgresSirJobs implements CanonicalAnalysisJobs {
  constructor(
    private readonly db: NarysDatabase,
    private readonly snapshots: PostgresSirStore,
  ) {}

  /** Schedules the accepted revision and each verified branch interval's endpoints. */
  async synchronize(target: SirJobTarget, now: number): Promise<void> {
    await PostgresDatabase.transaction(this.db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, target.id);
      const workspace = await PostgresQuery.first<{ repository: string; initial: string }>(
        tx,
        sql`
        SELECT repository_id AS repository, initial_revision AS initial FROM architecture_workspace
        WHERE id = ${target.id}`,
      );
      if (workspace?.repository !== target.repository || workspace.initial !== target.revision)
        throw new Error('Workspace revision changed before scheduling canonical analysis');
      const head = await PostgresQuery.first<{ frontier: string }>(
        tx,
        sql`SELECT frontier FROM merge_scan WHERE workspace_id = ${target.id}`,
      );
      const revision = head?.frontier ?? target.revision;
      await tx.execute(sql`INSERT INTO sir_worker_job (workspace_id, revision_identifier, created_at, next_attempt_at)
        VALUES (${target.id}, ${target.revision}, ${now}, ${now}), (${target.id}, ${revision}, ${now}, ${now})
        ON CONFLICT DO NOTHING`);
      await tx.execute(sql`WITH intervals AS (${PostgresComparisonIntervals.forWorkspace(target.id)})
        INSERT INTO sir_worker_job (workspace_id, revision_identifier, created_at, next_attempt_at)
        SELECT workspace_id, revision, ${now}::bigint, ${now}::bigint FROM (
          SELECT workspace_id, baseline AS revision FROM intervals WHERE target IS NOT NULL
          UNION
          SELECT workspace_id, target AS revision FROM intervals WHERE baseline IS NOT NULL
        ) AS endpoints WHERE revision IS NOT NULL ON CONFLICT DO NOTHING`);
      let desired = await this.snapshots.desired(target.id, tx);
      if (desired?.origin.revision !== revision) {
        desired = await this.snapshots.request(
          target.id,
          {
            repository: target.repository,
            revision,
          },
          tx,
        );
      }
      const headState = await PostgresQuery.first<{
        generation: number;
      }>(
        tx,
        sql`SELECT activated_generation::float8 AS generation
          FROM sir_workspace_head WHERE workspace_id = ${target.id}`,
      );
      const ready = await PostgresQuery.first<{ snapshotId: string }>(
        tx,
        sql`SELECT snapshot_id AS "snapshotId"
          FROM sir_worker_job WHERE workspace_id = ${target.id} AND revision_identifier = ${revision}
          AND state = 'complete' AND outcome_json->>'eligibility' = 'eligible'`,
      );
      if (
        ready !== undefined &&
        headState !== undefined &&
        headState.generation < desired.generation &&
        (await this.canActivate(tx, target.id, revision))
      )
        await this.snapshots.activate(
          desired,
          CanonicalIdentity.decodeSnapshotId(ready.snapshotId),
          tx,
        );
    });
  }

  /** Claims work without taking over a lease that is still active. */
  claim(workspaceId: string, now: number): Promise<SirJob | undefined> {
    const token = randomUUID();
    return PostgresQuery.first<Pick<SirJob, keyof SirJob>>(
      this.db,
      sql`
      WITH claim AS (
        SELECT j.revision_identifier FROM sir_worker_job j
        LEFT JOIN sir_workspace_head h ON h.workspace_id = j.workspace_id
        WHERE j.workspace_id = ${workspaceId} AND j.state = 'queued' AND j.next_attempt_at <= ${now}
          AND (j.lease_expires_at IS NULL OR j.lease_expires_at <= ${now})
        ORDER BY j.revision_identifier <> h.desired_revision_identifier, j.next_attempt_at, j.revision_identifier COLLATE "C"
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED
      )
      UPDATE sir_worker_job j SET lease_token = ${token}, lease_expires_at = ${now + leaseDurationMs}
      FROM claim WHERE j.workspace_id = ${workspaceId} AND j.revision_identifier = claim.revision_identifier
      RETURNING j.workspace_id AS "workspaceId", j.revision_identifier AS revision, j.lease_token AS token,
        j.created_at::float8 AS "createdAt", j.submission_digest AS submission, j.submitted_at::float8 AS "submittedAt",
        (j.outcome_json->>'publicationGeneration')::float8 AS "submissionGeneration", j.receipt_json::text AS receipt,
        (SELECT target_generation::float8 FROM sir_workspace_head h WHERE h.workspace_id = j.workspace_id
          AND h.desired_revision_identifier = j.revision_identifier) AS generation`,
    );
  }

  /** Records intent before a potentially billable remote session is created. */
  async submitting(
    job: SirJob,
    digest: string,
    now: number,
    evidence?: CanonicalJobEvidence,
  ): Promise<void> {
    const outcome = JSON.stringify({
      phase: 'session-submission',
      publicationGeneration: job.generation,
      evidence,
    });
    const result = await this.db
      .execute(sql`UPDATE sir_worker_job SET submission_digest = ${digest}, submitted_at = ${now},
      outcome_json = ${outcome}
      WHERE ${this.current(job, now)} AND submission_digest IS NULL`);
    if (result.rowCount !== 1) throw new Error('Canonical submission lease or intent was lost');
  }

  /** Checkpoints the exact hosted session before the next worker poll. */
  async defer(job: SirJob, receipt: string | null, now: number): Promise<void> {
    const result = await this.db
      .execute(sql`UPDATE sir_worker_job SET receipt_json = coalesce(${receipt}, receipt_json),
      next_attempt_at = ${now + 5_000}, lease_token = NULL, lease_expires_at = NULL
      WHERE ${this.current(job, now)}`);
    if (result.rowCount !== 1) throw new Error('Canonical job lease was lost before checkpoint');
  }

  /** Discloses a terminal condition while retaining the last admitted workspace snapshot. */
  async fail(job: SirJob, code: string, now: number, outcome?: CanonicalJobOutcome): Promise<void> {
    const outcomeJson = JSON.stringify(outcome ?? { phase: 'failed', reason: code });
    await this.db.execute(sql`UPDATE sir_worker_job SET state = 'failed', failure = ${code},
      outcome_json = CASE
        WHEN jsonb_typeof(outcome_json#>'{evidence,sourceScope}') = 'object'
          THEN jsonb_set(${outcomeJson}::jsonb, '{evidence}',
            jsonb_build_object('sourceScope', outcome_json#>'{evidence,sourceScope}') ||
            coalesce((${outcomeJson}::jsonb)->'evidence', '{}'::jsonb))
        ELSE ${outcomeJson}::jsonb
      END,
      lease_token = NULL, lease_expires_at = NULL WHERE ${this.current(job, now)}`);
  }

  /** Commits snapshot, head activation when current, and job completion atomically. */
  async publish(
    job: SirJob,
    snapshot: SirSnapshot,
    declarations: RevisionComparisonInput,
    now: number,
    extraction: ExtractionRun,
    evidence: CanonicalJobEvidence,
  ): Promise<void> {
    const status = extraction.status();
    const candidate = snapshot.serialize();
    const primary = snapshot.record(candidate.sourceRevisionId);
    if (
      candidate.snapshotId !== declarations.snapshotId ||
      status.phase !== ExtractionPhase.Admitted ||
      status.candidateId !== candidate.snapshotId ||
      status.target.workspaceId !== job.workspaceId ||
      primary?.kind !== 'SourceRevision' ||
      primary.revisionIdentifier !== job.revision
    )
      throw new Error('Comparison descriptors do not belong to this snapshot');
    const eligible = FirstMapEligibility.eligible(candidate, { extraction: status, evidence });
    const activated = await PostgresDatabase.transaction(this.db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, job.workspaceId);
      if (
        (await PostgresQuery.first(
          tx,
          sql`SELECT 1 FROM sir_worker_job WHERE ${this.current(job, now)} FOR UPDATE`,
        )) === undefined
      )
        throw new Error('Canonical job lease was lost before publication');
      const desired = await this.snapshots.desired(job.workspaceId, tx);
      const current =
        eligible &&
        desired?.origin.revision === job.revision &&
        desired.generation === status.target.publicationGeneration &&
        (await this.canActivate(tx, job.workspaceId, job.revision))
          ? desired
          : undefined;
      if (current !== undefined) {
        await this.snapshots.publish(current, snapshot, tx);
      } else {
        await this.snapshots.retain(job.workspaceId, snapshot, tx);
      }
      const outcome = JSON.stringify({
        extraction: {
          ...status,
          phase: current === undefined ? ExtractionPhase.Retained : ExtractionPhase.Published,
        },
        evidence,
        eligibility: eligible ? 'eligible' : 'withheld',
      });
      const complete = await tx.execute(sql`UPDATE sir_worker_job SET state = 'complete',
        snapshot_id = ${snapshot.serialize().snapshotId}, failure = NULL,
        declarations_json = ${JSON.stringify(declarations)},
        outcome_json = ${outcome},
        lease_token = NULL, lease_expires_at = NULL WHERE ${this.current(job, now)}`);
      if (complete.rowCount !== 1)
        throw new Error('Canonical job lease was lost during publication');
      return current;
    });
    if (activated === undefined) extraction.markRetained(candidate.snapshotId);
    else extraction.markPublished(candidate.snapshotId, activated.generation);
  }

  /** Compares the exact admitted snapshots of a verified merge interval once both are available. */
  compareNext(workspaceId: string): Promise<boolean> {
    return PostgresDatabase.transaction(this.db, async (tx) => {
      await PostgresQuery.lockWorkspace(tx, workspaceId);
      const entry = await PostgresQuery.first<{ id: string; baseline: string; target: string }>(
        tx,
        sql`
        SELECT i.id AS id, baseline.declarations_json::text AS baseline, target.declarations_json::text AS target
        FROM (${PostgresComparisonIntervals.forWorkspace(workspaceId)}) i JOIN sir_worker_job baseline
          ON baseline.workspace_id = i.workspace_id AND baseline.revision_identifier = i.baseline
        JOIN sir_worker_job target
          ON target.workspace_id = i.workspace_id AND target.revision_identifier = i.target
        WHERE baseline.state = 'complete' AND target.state = 'complete' AND NOT EXISTS (
            SELECT 1 FROM sir_comparison c WHERE c.workspace_id = i.workspace_id AND c.integration_id = i.id
              AND c.baseline_snapshot_id = baseline.snapshot_id AND c.target_snapshot_id = target.snapshot_id
          )
        ORDER BY i.id LIMIT 1`,
      );
      if (entry === undefined) return false;
      const baseline = this.declarations(entry.baseline);
      const target = this.declarations(entry.target);
      const result = RevisionComparison.between(baseline, target);
      await tx.execute(sql`INSERT INTO sir_comparison
        (workspace_id, integration_id, baseline_snapshot_id, target_snapshot_id, result_json)
        VALUES (${workspaceId}, ${entry.id}, ${result.baseline}, ${result.target}, ${JSON.stringify(result)})
        ON CONFLICT (workspace_id, integration_id) DO UPDATE SET
          baseline_snapshot_id = excluded.baseline_snapshot_id, target_snapshot_id = excluded.target_snapshot_id,
          result_json = excluded.result_json`);
      await CanonicalIntegrationPartitions.replaceReady(tx, workspaceId);
      return true;
    });
  }

  /** Returns a previously admitted revision for an authorized workspace comparison. */
  async snapshot(workspaceId: string, revision: string): Promise<SnapshotId | undefined> {
    const row = await PostgresQuery.first<{ snapshotId: string }>(
      this.db,
      sql`SELECT snapshot_id AS "snapshotId"
      FROM sir_worker_job WHERE workspace_id = ${workspaceId} AND revision_identifier = ${revision} AND state = 'complete'`,
    );
    return row === undefined ? undefined : CanonicalIdentity.decodeSnapshotId(row.snapshotId);
  }

  private declarations(json: string): RevisionComparisonInput {
    const { snapshotId, records, ...scope } = declarationsSchema.parse(JSON.parse(json));
    return {
      ...scope,
      snapshotId: CanonicalIdentity.decodeSnapshotId(snapshotId),
      records: records.map(({ id, digest, ...anchor }) => ({
        ...anchor,
        id: CanonicalIdentity.decodeRecordId(id),
        digest: CanonicalIdentity.decodeSha256(digest),
      })),
    };
  }

  private async canActivate(
    tx: NarysTransaction,
    workspaceId: string,
    revision: string,
  ): Promise<boolean> {
    const head = await PostgresQuery.first<{ initial: string; displayed: string | null }>(
      tx,
      sql`
      SELECT w.initial_revision AS initial, s.revision_identifier AS displayed
      FROM architecture_workspace w
      LEFT JOIN sir_workspace_head h ON h.workspace_id = w.id
      LEFT JOIN sir_snapshot s ON s.workspace_id = h.workspace_id AND s.snapshot_pk = h.active_snapshot_pk
      WHERE w.id = ${workspaceId}`,
    );
    if (head === undefined) return false;
    if (head.displayed === null) return revision === head.initial;
    if (head.displayed === revision) return true;
    const intervals = await PostgresQuery.rows<
      Pick<BranchIntervalCoverage, keyof BranchIntervalCoverage>
    >(tx, PostgresComparisonIntervals.mapCoverage(workspaceId));
    return WorkspaceModelHead.hasContinuousCoverage(head.displayed, revision, intervals);
  }

  private current(job: SirJob, now: number) {
    return sql`workspace_id = ${job.workspaceId} AND revision_identifier = ${job.revision}
      AND state = 'queued' AND lease_token = ${job.token} AND lease_expires_at > ${now}`;
  }
}
