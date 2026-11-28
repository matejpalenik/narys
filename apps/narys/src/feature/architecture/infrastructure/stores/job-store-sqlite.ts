import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, lte, or, sql } from 'drizzle-orm';
import { analysisAttemptTimeoutMs } from '../../application/analysis-worker';
import type { AnalysisJobs, AnalysisLease, JobFailure } from '../../application/workspace-ports';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import { analysisJob } from '../adapters/sqlite/schema-sqlite';

/** Leaves a short commit window after the worker's network and analysis deadline. */
export const leaseDurationMs = analysisAttemptTimeoutMs + 10_000;

/** Persists setup work and claims due jobs with a compare-and-swap lease. */
export class SqliteAnalysisJobs implements AnalysisJobs {
  constructor(private readonly db: NarysDatabase) {}

  /** Claims one due or expired job; a concurrent worker can win only one conditional update. */
  leaseDue(now: number, workspaceId?: string): AnalysisLease | undefined {
    return this.db.transaction((transaction) => {
      const due = or(
        and(
          or(eq(analysisJob.status, 'queued'), eq(analysisJob.status, 'retry')),
          lte(analysisJob.nextAttemptAt, now),
        ),
        and(eq(analysisJob.status, 'running'), lte(analysisJob.leaseExpiresAt, now)),
      );
      const job = transaction
        .select()
        .from(analysisJob)
        .where(workspaceId === undefined ? due : and(eq(analysisJob.workspaceId, workspaceId), due))
        .orderBy(asc(analysisJob.createdAt))
        .limit(1)
        .get();
      if (job === undefined) return undefined;
      const token = randomUUID();
      const claimed = transaction
        .update(analysisJob)
        .set({
          status: 'running',
          attempts: sql`${analysisJob.attempts} + 1`,
          leaseToken: token,
          leaseExpiresAt: now + leaseDurationMs,
        })
        .where(
          and(
            eq(analysisJob.id, job.id),
            ...(workspaceId === undefined ? [] : [eq(analysisJob.workspaceId, workspaceId)]),
            or(
              and(
                or(eq(analysisJob.status, 'queued'), eq(analysisJob.status, 'retry')),
                lte(analysisJob.nextAttemptAt, now),
              ),
              and(eq(analysisJob.status, 'running'), lte(analysisJob.leaseExpiresAt, now)),
            ),
          ),
        )
        .run();
      if (claimed.changes !== 1) return undefined;
      return {
        id: job.id,
        workspaceId: job.workspaceId,
        repositoryId: job.repositoryId,
        path: job.path,
        revision: job.revision,
        token,
        attempt: job.attempts + 1,
      };
    });
  }

  /** Requeues only the job still owned by the supplied lease token. */
  recordFailure(input: {
    readonly lease: AnalysisLease;
    readonly outcome: JobFailure;
  }): 'recorded' | 'lease-lost' {
    const updated = this.db
      .update(analysisJob)
      .set({
        status: 'retry',
        nextAttemptAt: input.outcome.retryAt,
        leaseToken: null,
        leaseExpiresAt: null,
        lastFailure: input.outcome.message,
      })
      .where(
        and(
          eq(analysisJob.id, input.lease.id),
          eq(analysisJob.workspaceId, input.lease.workspaceId),
          eq(analysisJob.status, 'running'),
          eq(analysisJob.leaseToken, input.lease.token),
          gt(analysisJob.leaseExpiresAt, Date.now()),
        ),
      )
      .run();
    return updated.changes === 1 ? 'recorded' : 'lease-lost';
  }
}
