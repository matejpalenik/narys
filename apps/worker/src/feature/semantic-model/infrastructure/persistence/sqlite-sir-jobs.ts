import { CanonicalIntegrationPartitions } from '@narys/workspace/architecture/infrastructure/stores/canonical-integration-partitions';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import type { SnapshotId } from '@narys/sir';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  type CanonicalAnalysisJobs,
  type CanonicalJobEvidence,
  type CanonicalJobOutcome,
  FirstMapEligibility,
  type SirJob,
} from '../../application/canonical-analysis-jobs';
import { ExtractionPhase, type ExtractionRun } from '../../domain/extraction-run';
import { RevisionComparison, type RevisionComparisonInput } from '../../domain/revision-comparison';
import type { SirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';
import {
  type BranchIntervalCoverage,
  WorkspaceModelHead,
} from '@narys/workspace/semantic-model/domain/workspace-model-head';
import type { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SqliteComparisonIntervals } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-comparison-intervals';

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
export class SqliteSirJobs<
  Schema extends Record<string, unknown> = Record<string, never>,
> implements CanonicalAnalysisJobs {
  constructor(
    private readonly db: BetterSQLite3Database<Schema>,
    private readonly snapshots: SqliteSirStore<Schema>,
  ) {}

  /** Schedules the accepted revision and each verified branch interval's endpoints. */
  synchronize(target: SirJobTarget, now: number): void {
    this.db.transaction(
      (tx) => {
        const workspace = tx.get<{ repository: string; initial: string }>(sql`
        SELECT repository_id AS repository, initial_revision AS initial FROM architecture_workspace
        WHERE id = ${target.id}`);
        if (workspace?.repository !== target.repository || workspace.initial !== target.revision)
          throw new Error('Workspace revision changed before scheduling canonical analysis');
        const head = tx.get<{ frontier: string }>(
          sql`SELECT frontier FROM merge_scan WHERE workspace_id = ${target.id}`,
        );
        const revision = head?.frontier ?? target.revision;
        tx.run(sql`INSERT INTO sir_worker_job (workspace_id, revision_identifier, created_at, next_attempt_at)
        VALUES (${target.id}, ${target.revision}, ${now}, ${now}), (${target.id}, ${revision}, ${now}, ${now})
        ON CONFLICT DO NOTHING`);
        tx.run(sql`WITH intervals AS (${SqliteComparisonIntervals.forWorkspace(target.id)})
        INSERT INTO sir_worker_job (workspace_id, revision_identifier, created_at, next_attempt_at)
        SELECT workspace_id, revision, ${now}, ${now} FROM (
          SELECT workspace_id, baseline AS revision FROM intervals WHERE target IS NOT NULL
          UNION
          SELECT workspace_id, target AS revision FROM intervals WHERE baseline IS NOT NULL
        ) WHERE revision IS NOT NULL ON CONFLICT DO NOTHING`);
        let desired = this.snapshots.desired(target.id);
        if (desired?.origin.revision !== revision) {
          desired = this.snapshots.request(target.id, {
            repository: target.repository,
            revision,
          });
        }
        const headState = tx.get<{
          generation: number;
        }>(sql`SELECT activated_generation AS generation
          FROM sir_workspace_head WHERE workspace_id = ${target.id}`);
        const ready = tx.get<{ snapshotId: string }>(sql`SELECT snapshot_id AS snapshotId
          FROM sir_worker_job WHERE workspace_id = ${target.id} AND revision_identifier = ${revision}
          AND state = 'complete' AND json_extract(outcome_json, '$.eligibility') = 'eligible'`);
        if (
          ready !== undefined &&
          headState !== undefined &&
          headState.generation < desired.generation &&
          this.canActivate(tx, target.id, revision)
        )
          this.snapshots.activate(desired, CanonicalIdentity.decodeSnapshotId(ready.snapshotId));
      },
      { behavior: 'immediate' },
    );
  }

  /** Claims work without taking over a lease that is still active. */
  claim(workspaceId: string, now: number): SirJob | undefined {
    const token = randomUUID();
    return this.db.transaction(
      (tx) =>
        tx.get<SirJob>(sql`UPDATE sir_worker_job
      SET lease_token = ${token}, lease_expires_at = ${now + leaseDurationMs}
      WHERE workspace_id = ${workspaceId} AND revision_identifier = (
        SELECT j.revision_identifier FROM sir_worker_job j LEFT JOIN sir_workspace_head h ON h.workspace_id = j.workspace_id
        WHERE j.workspace_id = ${workspaceId} AND j.state = 'queued' AND j.next_attempt_at <= ${now}
          AND (j.lease_expires_at IS NULL OR j.lease_expires_at <= ${now})
        ORDER BY j.revision_identifier <> h.desired_revision_identifier, j.next_attempt_at, j.revision_identifier LIMIT 1
      )
      RETURNING workspace_id AS workspaceId, revision_identifier AS revision, lease_token AS token,
        created_at AS createdAt, submission_digest AS submission, submitted_at AS submittedAt,
        json_extract(outcome_json, '$.publicationGeneration') AS submissionGeneration,
        receipt_json AS receipt, (SELECT target_generation FROM sir_workspace_head h
          WHERE h.workspace_id = sir_worker_job.workspace_id AND
            h.desired_revision_identifier = sir_worker_job.revision_identifier) AS generation`),
      { behavior: 'immediate' },
    );
  }

  /** Records intent before a potentially billable remote session is created. */
  submitting(job: SirJob, digest: string, now: number, evidence?: CanonicalJobEvidence): void {
    const outcome = JSON.stringify({
      phase: 'session-submission',
      publicationGeneration: job.generation,
      evidence,
    });
    const result = this.db
      .run(sql`UPDATE sir_worker_job SET submission_digest = ${digest}, submitted_at = ${now},
      outcome_json = ${outcome}
      WHERE ${this.current(job, now)} AND submission_digest IS NULL`);
    if (result.changes !== 1) throw new Error('Canonical submission lease or intent was lost');
  }

  /** Checkpoints the exact hosted session before the next worker poll. */
  defer(job: SirJob, receipt: string | null, now: number): void {
    const result = this.db
      .run(sql`UPDATE sir_worker_job SET receipt_json = coalesce(${receipt}, receipt_json),
      next_attempt_at = ${now + 5_000}, lease_token = NULL, lease_expires_at = NULL
      WHERE ${this.current(job, now)}`);
    if (result.changes !== 1) throw new Error('Canonical job lease was lost before checkpoint');
  }

  /** Discloses a terminal condition while retaining the last admitted workspace snapshot. */
  fail(job: SirJob, code: string, now: number, outcome?: CanonicalJobOutcome): void {
    const outcomeJson = JSON.stringify(outcome ?? { phase: 'failed', reason: code });
    this.db.run(sql`UPDATE sir_worker_job SET state = 'failed', failure = ${code},
      outcome_json = CASE
        WHEN json_type(outcome_json, '$.evidence.sourceScope') = 'object'
          THEN json_insert(${outcomeJson}, '$.evidence.sourceScope',
            json_extract(outcome_json, '$.evidence.sourceScope'))
        ELSE ${outcomeJson}
      END,
      lease_token = NULL, lease_expires_at = NULL WHERE ${this.current(job, now)}`);
  }

  /** Commits snapshot, head activation when current, and job completion atomically. */
  publish(
    job: SirJob,
    snapshot: SirSnapshot,
    declarations: RevisionComparisonInput,
    now: number,
    extraction: ExtractionRun,
    evidence: CanonicalJobEvidence,
  ): void {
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
    const activated = this.db.transaction(
      (tx) => {
        if (tx.get(sql`SELECT 1 FROM sir_worker_job WHERE ${this.current(job, now)}`) === undefined)
          throw new Error('Canonical job lease was lost before publication');
        const desired = this.snapshots.desired(job.workspaceId);
        const current =
          eligible &&
          desired?.origin.revision === job.revision &&
          desired.generation === status.target.publicationGeneration &&
          this.canActivate(tx, job.workspaceId, job.revision)
            ? desired
            : undefined;
        if (current !== undefined) {
          this.snapshots.publish(current, snapshot);
        } else {
          this.snapshots.retain(job.workspaceId, snapshot);
        }
        const outcome = JSON.stringify({
          extraction: {
            ...status,
            phase: current === undefined ? ExtractionPhase.Retained : ExtractionPhase.Published,
          },
          evidence,
          eligibility: eligible ? 'eligible' : 'withheld',
        });
        const complete = tx.run(sql`UPDATE sir_worker_job SET state = 'complete',
        snapshot_id = ${snapshot.serialize().snapshotId}, failure = NULL,
        declarations_json = ${JSON.stringify(declarations)},
        outcome_json = ${outcome},
        lease_token = NULL, lease_expires_at = NULL WHERE ${this.current(job, now)}`);
        if (complete.changes !== 1)
          throw new Error('Canonical job lease was lost during publication');
        return current;
      },
      { behavior: 'immediate' },
    );
    if (activated === undefined) extraction.markRetained(candidate.snapshotId);
    else extraction.markPublished(candidate.snapshotId, activated.generation);
  }

  /** Compares the exact admitted snapshots of a verified merge interval once both are available. */
  compareNext(workspaceId: string): boolean {
    return this.db.transaction(
      (tx) => {
        const entry = tx.get<{ id: string; baseline: string; target: string }>(sql`
        SELECT i.id AS id, baseline.declarations_json AS baseline, target.declarations_json AS target
        FROM (${SqliteComparisonIntervals.forWorkspace(workspaceId)}) i JOIN sir_worker_job baseline
          ON baseline.workspace_id = i.workspace_id AND baseline.revision_identifier = i.baseline
        JOIN sir_worker_job target
          ON target.workspace_id = i.workspace_id AND target.revision_identifier = i.target
        WHERE baseline.state = 'complete' AND target.state = 'complete' AND NOT EXISTS (
            SELECT 1 FROM sir_comparison c WHERE c.workspace_id = i.workspace_id AND c.integration_id = i.id
              AND c.baseline_snapshot_id = baseline.snapshot_id AND c.target_snapshot_id = target.snapshot_id
          )
        ORDER BY i.id LIMIT 1`);
        if (entry === undefined) return false;
        const baseline = this.declarations(entry.baseline);
        const target = this.declarations(entry.target);
        const result = RevisionComparison.between(baseline, target);
        tx.run(sql`INSERT INTO sir_comparison
        (workspace_id, integration_id, baseline_snapshot_id, target_snapshot_id, result_json)
        VALUES (${workspaceId}, ${entry.id}, ${result.baseline}, ${result.target}, ${JSON.stringify(result)})
        ON CONFLICT (workspace_id, integration_id) DO UPDATE SET
          baseline_snapshot_id = excluded.baseline_snapshot_id, target_snapshot_id = excluded.target_snapshot_id,
          result_json = excluded.result_json`);
        CanonicalIntegrationPartitions.replaceReady(tx, workspaceId);
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  /** Returns a previously admitted revision for an authorized workspace comparison. */
  snapshot(workspaceId: string, revision: string): SnapshotId | undefined {
    const row = this.db.get<{ snapshotId: string }>(sql`SELECT snapshot_id AS snapshotId
      FROM sir_worker_job WHERE workspace_id = ${workspaceId} AND revision_identifier = ${revision} AND state = 'complete'`);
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

  private canActivate(
    tx: Pick<BetterSQLite3Database<Schema>, 'get' | 'all'>,
    workspaceId: string,
    revision: string,
  ): boolean {
    const head = tx.get<{ initial: string; displayed: string | null }>(sql`
      SELECT w.initial_revision AS initial, s.revision_identifier AS displayed
      FROM architecture_workspace w
      LEFT JOIN sir_workspace_head h ON h.workspace_id = w.id
      LEFT JOIN sir_snapshot s ON s.workspace_id = h.workspace_id AND s.snapshot_pk = h.active_snapshot_pk
      WHERE w.id = ${workspaceId}`);
    if (head === undefined) return false;
    if (head.displayed === null) return revision === head.initial;
    if (head.displayed === revision) return true;
    const intervals = tx.all<Omit<BranchIntervalCoverage, 'checked'> & { checked: number }>(
      SqliteComparisonIntervals.mapCoverage(workspaceId),
    );
    return WorkspaceModelHead.hasContinuousCoverage(
      head.displayed,
      revision,
      intervals.map((interval) => ({ ...interval, checked: interval.checked === 1 })),
    );
  }

  private current(job: SirJob, now: number) {
    return sql`workspace_id = ${job.workspaceId} AND revision_identifier = ${job.revision}
      AND state = 'queued' AND lease_token = ${job.token} AND lease_expires_at > ${now}`;
  }
}
