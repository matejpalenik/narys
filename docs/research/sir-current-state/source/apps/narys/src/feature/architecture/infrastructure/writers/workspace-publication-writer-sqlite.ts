import { and, eq, gt, sql } from 'drizzle-orm';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
} from '../../domain/repository-analysis';
import { session } from '../access/schema-auth-sqlite';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import {
  analysisJob,
  architecturePublication,
  architectureWorkspace,
  repositoryAnalysisRun,
  workspaceGrant,
} from '../adapters/sqlite/schema-sqlite';
import type {
  WorkspacePublicationWriter,
  SaveWorkspaceConfiguration,
  CommitWorkspacePublication,
} from '../../application/workspace-ports';

class PublicationConflict extends Error {}
class LostLease extends Error {}

/** Commits workspace setup and first work or one complete map revision and job outcome. */
export class SqliteWorkspacePublicationWriter implements WorkspacePublicationWriter {
  constructor(
    private readonly db: NarysDatabase,
    private readonly onboardingMode = OnboardingMode.Batched,
  ) {}

  /** Rechecks the grant and session bound, then atomically saves configuration and one initial job. */
  saveConfiguration(input: SaveWorkspaceConfiguration): 'saved' | 'conflict' | 'denied' {
    const { aggregate, actor } = input;
    if (
      actor.role !== 'maintainer' ||
      actor.workspaceId !== aggregate.state.id ||
      actor.repositoryId !== aggregate.state.repositoryId ||
      actor.bootstrapMaintainer !== true
    )
      return 'denied';

    return this.db.transaction(
      (transaction) => {
        const now = Date.now();
        if (actor.sessionExpiresAt <= now || now - actor.repositoryVerifiedAt >= 60_000)
          return 'denied';
        const currentSession = transaction
          .select({ id: session.id })
          .from(session)
          .where(
            and(
              eq(session.id, actor.sessionId),
              eq(session.userId, actor.userId),
              gt(session.expiresAt, new Date(now)),
            ),
          )
          .get();
        if (currentSession === undefined) return 'denied';

        const exists = transaction
          .select({ id: architectureWorkspace.id })
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, aggregate.state.id))
          .get();
        if (exists !== undefined) {
          const grant = transaction
            .select({ role: workspaceGrant.role })
            .from(workspaceGrant)
            .where(
              and(
                eq(workspaceGrant.workspaceId, aggregate.state.id),
                eq(workspaceGrant.userId, actor.userId),
              ),
            )
            .get();
          return grant?.role === 'maintainer' ? 'conflict' : 'denied';
        }
        if (input.expectedVersion !== 0) return 'conflict';
        transaction
          .insert(architectureWorkspace)
          .values({
            id: aggregate.state.id,
            repositoryId: aggregate.state.repositoryId,
            repositoryOwner: aggregate.state.repositoryOwner,
            repositoryName: aggregate.state.repositoryName,
            repositoryUrl: aggregate.state.repositoryUrl,
            selectedPath: aggregate.state.path,
            trackedBranch: aggregate.state.trackedBranch ?? null,
            initialRevision: aggregate.state.initialRevision,
            currentRevision: null,
            configuredBy: actor.userId,
            version: 1,
            createdAt: now,
          })
          .run();
        transaction
          .insert(workspaceGrant)
          .values({
            workspaceId: aggregate.state.id,
            userId: actor.userId,
            role: 'maintainer',
            createdAt: now,
          })
          .run();
        if (aggregate.state.trackedBranch !== undefined) {
          transaction
            .insert(repositoryAnalysisRun)
            .values({
              workspaceId: aggregate.state.id,
              commit: aggregate.state.initialRevision,
              onboardingMode: this.onboardingMode,
              status: AnalysisScopeStatus.Queued,
              phase: AnalysisPhase.Inventory,
              nextAttemptAt: now,
            })
            .run();
          return 'saved';
        }
        transaction
          .insert(analysisJob)
          .values({
            workspaceId: aggregate.state.id,
            repositoryId: aggregate.state.repositoryId,
            path: aggregate.state.path,
            revision: aggregate.state.initialRevision,
            status: 'queued',
            attempts: 0,
            nextAttemptAt: now,
            createdAt: now,
          })
          .run();
        return 'saved';
      },
      { behavior: 'immediate' },
    );
  }

  /** Commits map payload, evidence, workspace pointer and job completion under version and lease guards. */
  commitPublication(input: CommitWorkspacePublication): 'saved' | 'conflict' | 'lease-lost' {
    const now = Date.now();
    try {
      return this.db.transaction((transaction) => {
        const job = transaction
          .select()
          .from(analysisJob)
          .where(
            and(
              eq(analysisJob.id, input.lease.id),
              eq(analysisJob.workspaceId, input.lease.workspaceId),
              eq(analysisJob.status, 'running'),
              eq(analysisJob.leaseToken, input.lease.token),
              gt(analysisJob.leaseExpiresAt, now),
            ),
          )
          .get();
        if (job === undefined) throw new LostLease();

        const workspace = transaction
          .select()
          .from(architectureWorkspace)
          .where(eq(architectureWorkspace.id, input.lease.workspaceId))
          .get();
        if (
          workspace === undefined ||
          workspace.id !== input.transition.workspaceId ||
          workspace.version !== input.expectedVersion ||
          workspace.repositoryId !== input.transition.repositoryId ||
          workspace.initialRevision !== input.transition.commit ||
          workspace.selectedPath !== input.transition.path ||
          input.lease.revision !== input.transition.commit
        )
          throw new PublicationConflict();

        const inserted = transaction
          .insert(architecturePublication)
          .values({
            workspaceId: input.transition.workspaceId,
            revision: input.transition.commit,
            payload: input.transition,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
        if (inserted.changes !== 1) throw new PublicationConflict();
        const updatedWorkspace = transaction
          .update(architectureWorkspace)
          .set({
            currentRevision: input.transition.commit,
            version: sql`${architectureWorkspace.version} + 1`,
          })
          .where(
            and(
              eq(architectureWorkspace.id, workspace.id),
              eq(architectureWorkspace.version, input.expectedVersion),
            ),
          )
          .run();
        if (updatedWorkspace.changes !== 1) throw new PublicationConflict();
        const completed = transaction
          .update(analysisJob)
          .set({ status: 'complete', leaseToken: null, leaseExpiresAt: null, lastFailure: null })
          .where(and(eq(analysisJob.id, job.id), eq(analysisJob.leaseToken, input.lease.token)))
          .run();
        if (completed.changes !== 1) throw new LostLease();
        return 'saved';
      });
    } catch (error) {
      if (error instanceof PublicationConflict) return 'conflict';
      if (error instanceof LostLease) return 'lease-lost';
      throw error;
    }
  }
}
