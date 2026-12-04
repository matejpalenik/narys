import { randomUUID } from 'node:crypto';
import { and, eq, gt, lte, or } from 'drizzle-orm';
import {
  RepositoryInventory,
  type AnalysisRunReference,
  type ArtifactDigest,
  type IndexedRevision,
  type RepositoryIndexResult,
  type RepositoryAnalysisLease,
  type RepositoryAnalysisStore,
} from '../../application/repository-analysis';
import { analysisAttemptTimeoutMs } from '../../application/analysis-worker';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
  projectIndexScopeId,
  type TrackedRepositoryEntry,
} from '../../domain/repository-analysis';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryCoverageEntry,
  repositoryInventoryEntry,
} from '../adapters/sqlite/schema-sqlite';

/** Persists repository inventory and project coverage under a revision-bound worker lease. */
export class SqliteRepositoryAnalysisStore implements RepositoryAnalysisStore {
  constructor(private readonly db: NarysDatabase) {}

  /** Reclaims unfinished runs without changing their accepted source identity. */
  leaseDue(now: number, workspaceId?: string): RepositoryAnalysisLease | undefined {
    return this.db.transaction(
      (transaction) => {
        const row = transaction
          .select({ run: repositoryAnalysisRun, workspace: architectureWorkspace })
          .from(repositoryAnalysisRun)
          .innerJoin(
            architectureWorkspace,
            and(
              eq(architectureWorkspace.id, repositoryAnalysisRun.workspaceId),
              eq(architectureWorkspace.initialRevision, repositoryAnalysisRun.commit),
            ),
          )
          .where(
            and(
              workspaceId === undefined
                ? undefined
                : eq(repositoryAnalysisRun.workspaceId, workspaceId),
              or(
                and(
                  or(
                    eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Queued),
                    eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Failed),
                  ),
                  lte(repositoryAnalysisRun.nextAttemptAt, now),
                ),
                and(
                  eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Running),
                  lte(repositoryAnalysisRun.leaseExpiresAt, now),
                ),
              ),
            ),
          )
          .orderBy(repositoryAnalysisRun.nextAttemptAt, repositoryAnalysisRun.id)
          .get();
        if (row === undefined || row.workspace.trackedBranch === null) return undefined;
        const token = randomUUID();
        transaction
          .update(repositoryAnalysisRun)
          .set({
            status: AnalysisScopeStatus.Running,
            leaseToken: token,
            leaseExpiresAt: now + analysisAttemptTimeoutMs + 10_000,
          })
          .where(eq(repositoryAnalysisRun.id, row.run.id))
          .run();
        return {
          phase: row.run.phase,
          token,
          run: this.runReference(row.run, row.workspace, row.workspace.trackedBranch),
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Loads the sealed inventory identity when an index attempt resumes. */
  inventoryFor(lease: RepositoryAnalysisLease): ArtifactDigest | undefined {
    return (
      this.db
        .select({ digest: repositoryAnalysisRun.inventoryDigest })
        .from(repositoryAnalysisRun)
        .where(and(this.fence(lease), eq(repositoryAnalysisRun.phase, AnalysisPhase.Index)))
        .get()?.digest ?? undefined
    );
  }

  /** Makes the complete tree visible in the same transaction that seals its inventory. */
  saveInventory(
    lease: RepositoryAnalysisLease,
    inventory: readonly TrackedRepositoryEntry[],
    digest: ArtifactDigest,
  ): boolean {
    RepositoryInventory.verify(inventory);
    return this.db.transaction(
      (transaction) => {
        const saved = transaction
          .update(repositoryAnalysisRun)
          .set({ phase: AnalysisPhase.Index, inventoryDigest: digest })
          .where(and(this.fence(lease), eq(repositoryAnalysisRun.phase, AnalysisPhase.Inventory)))
          .run();
        if (saved.changes === 0) return false;
        for (let start = 0; start < inventory.length; start += 250) {
          transaction
            .insert(repositoryInventoryEntry)
            .values(
              inventory.slice(start, start + 250).map((entry) => ({
                ...entry,
                runId: lease.run.runId,
                parent: entry.path.slice(0, Math.max(0, entry.path.lastIndexOf('/'))),
              })),
            )
            .run();
        }
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  /** Completes indexing while retaining each project's distinct coverage outcome. */
  saveIndex(lease: RepositoryAnalysisLease, result: RepositoryIndexResult): boolean {
    return this.db.transaction(
      (tx) => {
        const saved = tx
          .update(repositoryAnalysisRun)
          .set({
            status: AnalysisScopeStatus.Checked,
            coverage: result.coverage.map(({ project, status, reason, index }) => ({
              project,
              status,
              reason,
              index,
            })),
            indexDigest: result.index,
            leaseToken: null,
            leaseExpiresAt: null,
          })
          .where(and(this.fence(lease), eq(repositoryAnalysisRun.phase, AnalysisPhase.Index)))
          .run();
        if (saved.changes !== 1) return false;
        for (const outcome of result.coverage) {
          const groupId = projectIndexScopeId(outcome);
          const paths = [...new Set(outcome.affectedPaths ?? [])];
          for (let offset = 0; offset < paths.length; offset += 250) {
            tx.insert(repositoryCoverageEntry)
              .values(
                paths.slice(offset, offset + 250).map((path) => ({
                  runId: lease.run.runId,
                  groupId,
                  path,
                })),
              )
              .onConflictDoNothing()
              .run();
          }
        }
        return true;
      },
      { behavior: 'immediate' },
    );
  }

  /** Reads the sealed run and binds it to the caller's approved registry snapshot. */
  indexedRevision(
    run: AnalysisRunReference,
    registry: ArtifactDigest,
  ): IndexedRevision | undefined {
    const row = this.db
      .select({ run: repositoryAnalysisRun, workspace: architectureWorkspace })
      .from(repositoryAnalysisRun)
      .innerJoin(
        architectureWorkspace,
        and(
          eq(architectureWorkspace.id, repositoryAnalysisRun.workspaceId),
          eq(architectureWorkspace.initialRevision, repositoryAnalysisRun.commit),
        ),
      )
      .where(
        and(
          eq(repositoryAnalysisRun.id, run.runId),
          eq(repositoryAnalysisRun.workspaceId, run.workspaceId),
          eq(repositoryAnalysisRun.commit, run.source.commit),
          eq(repositoryAnalysisRun.phase, AnalysisPhase.Index),
          eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Checked),
          eq(architectureWorkspace.repositoryId, run.source.sourceCodeRepository.id),
          eq(architectureWorkspace.trackedBranch, run.source.branch),
        ),
      )
      .get();
    if (
      row === undefined ||
      row.workspace.trackedBranch === null ||
      row.run.inventoryDigest === null ||
      row.run.coverage === null
    )
      return undefined;
    return {
      run: this.runReference(row.run, row.workspace, row.workspace.trackedBranch),
      inventory: row.run.inventoryDigest,
      index: row.run.indexDigest,
      registry,
      projectScopeIds: row.run.coverage.map(projectIndexScopeId),
    };
  }

  private runReference(
    run: typeof repositoryAnalysisRun.$inferSelect,
    workspace: typeof architectureWorkspace.$inferSelect,
    branch: string,
  ): AnalysisRunReference {
    return {
      workspaceId: workspace.id,
      runId: run.id,
      ...(run.onboardingMode === OnboardingMode.SingleSession && {
        onboardingMode: run.onboardingMode,
      }),
      source: {
        branch,
        commit: run.commit,
        sourceCodeRepository: {
          id: workspace.repositoryId,
          owner: workspace.repositoryOwner,
          name: workspace.repositoryName,
          url: workspace.repositoryUrl,
        },
      },
    };
  }

  /** Schedules recovery at the last durable phase and preserves any verified inventory. */
  fail(lease: RepositoryAnalysisLease, retryAt: number, inventoryReady: boolean): void {
    this.db
      .update(repositoryAnalysisRun)
      .set({
        status: AnalysisScopeStatus.Failed,
        nextAttemptAt: retryAt,
        leaseToken: null,
        leaseExpiresAt: null,
      })
      .where(
        and(
          this.fence(lease),
          eq(
            repositoryAnalysisRun.phase,
            inventoryReady ? AnalysisPhase.Index : AnalysisPhase.Inventory,
          ),
        ),
      )
      .run();
  }

  private fence({ run, token }: RepositoryAnalysisLease) {
    return and(
      eq(repositoryAnalysisRun.id, run.runId),
      eq(repositoryAnalysisRun.workspaceId, run.workspaceId),
      eq(repositoryAnalysisRun.commit, run.source.commit),
      eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Running),
      eq(repositoryAnalysisRun.leaseToken, token),
      gt(repositoryAnalysisRun.leaseExpiresAt, Date.now()),
    );
  }
}
