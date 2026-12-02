import { WorkspacePersistenceMapperSqlite } from '../mappers/workspace-persistence-mapper-sqlite';
import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { ExtractionLease, ExtractionStore } from '../../application/extraction-ports';
import type { ArtifactDigest } from '../../application/repository-analysis';
import { AnalysisPhase, AnalysisScopeStatus } from '../../domain/repository-analysis';
import { initialMapStatus } from '../../domain/extraction-publication';
import type { NarysDatabase } from '../adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryMapPublication,
} from '../adapters/sqlite/schema-sqlite';
import { SqliteRepositoryAnalysisStore } from './repository-analysis-store-sqlite';

class StaleExtraction extends Error {}

/** Checkpoints one attempt at a time and guards initial map publication. */
export class SqliteExtractionStore implements ExtractionStore {
  constructor(private readonly db: NarysDatabase) {}

  /** Claims a due sealed index under a short write transaction. */
  lease(now: number, registry: ArtifactDigest, workspaceId?: string): ExtractionLease | undefined {
    return this.db.transaction(
      (tx) => {
        const row = tx
          .select({
            workspace: architectureWorkspace,
            run: repositoryAnalysisRun,
            extraction: repositoryExtraction,
          })
          .from(repositoryAnalysisRun)
          .innerJoin(
            architectureWorkspace,
            and(
              eq(repositoryAnalysisRun.workspaceId, architectureWorkspace.id),
              eq(repositoryAnalysisRun.commit, architectureWorkspace.initialRevision),
            ),
          )
          .leftJoin(repositoryExtraction, eq(repositoryAnalysisRun.id, repositoryExtraction.runId))
          .where(
            and(
              workspaceId === undefined ? undefined : eq(architectureWorkspace.id, workspaceId),
              eq(repositoryAnalysisRun.phase, AnalysisPhase.Index),
              eq(repositoryAnalysisRun.status, AnalysisScopeStatus.Checked),
              isNull(architectureWorkspace.currentRevision),
              isNull(repositoryExtraction.completedAt),
              or(
                isNull(repositoryExtraction.runId),
                and(
                  eq(repositoryExtraction.registryDigest, registry),
                  lte(repositoryExtraction.nextAttemptAt, now),
                  or(
                    isNull(repositoryExtraction.leaseExpiresAt),
                    lte(repositoryExtraction.leaseExpiresAt, now),
                  ),
                ),
              ),
            ),
          )
          .orderBy(repositoryAnalysisRun.nextAttemptAt, repositoryAnalysisRun.id)
          .get();
        if (!row || row.workspace.trackedBranch === null) return undefined;
        const { workspace, run, extraction } = row;
        const indexed = new SqliteRepositoryAnalysisStore(tx).indexedRevision(
          {
            runId: run.id,
            workspaceId: workspace.id,
            source: {
              branch: row.workspace.trackedBranch,
              commit: run.commit,
              sourceCodeRepository: {
                id: workspace.repositoryId,
                owner: workspace.repositoryOwner,
                name: workspace.repositoryName,
                url: workspace.repositoryUrl,
              },
            },
          },
          registry,
        );
        if (indexed === undefined) return undefined;
        const fence = randomUUID();
        const leaseExpiresAt = Date.now() + 120_000;
        if (extraction)
          tx.update(repositoryExtraction)
            .set({ leaseToken: fence, leaseExpiresAt })
            .where(eq(repositoryExtraction.runId, run.id))
            .run();
        else
          tx.insert(repositoryExtraction)
            .values({
              runId: run.id,
              registryDigest: registry,
              nextAttemptAt: now,
              leaseToken: fence,
              leaseExpiresAt,
            })
            .run();
        return {
          indexed,
          fence,
          workspaceVersion: workspace.version,
          scopes: extraction?.scopes ?? null,
        };
      },
      { behavior: 'immediate' },
    );
  }

  /** Releases a lease only after retaining the exact scope checkpoint. */
  save(...[lease, scopes, due]: Parameters<ExtractionStore['save']>): boolean {
    return (
      this.db
        .update(repositoryExtraction)
        .set({ scopes, nextAttemptAt: due, leaseToken: null, leaseExpiresAt: null })
        .where(this.active(lease))
        .run().changes === 1
    );
  }

  /** Publishes one guarded generation or a terminal unavailable outcome as one write. */
  publish(
    ...[lease, scopes, map, graph, coverage]: Parameters<ExtractionStore['publish']>
  ): boolean {
    const { run } = lease.indexed;
    const now = Date.now();
    const status = initialMapStatus(
      true,
      scopes.map((scope) => scope.status),
      (map?.observations ?? []).filter((observation) => observation.status === 'supported').length,
    );
    if (status === 'pending' || (map === null) !== (status === 'unavailable')) return false;
    if (
      map !== null &&
      (map.commit !== run.source.commit ||
        map.workspaceId !== run.workspaceId ||
        map.repositoryId !== run.source.sourceCodeRepository.id)
    )
      return false;
    try {
      return this.db.transaction(
        (tx) => {
          const binding = and(
            eq(architectureWorkspace.id, run.workspaceId),
            eq(architectureWorkspace.version, lease.workspaceVersion),
            eq(architectureWorkspace.initialRevision, run.source.commit),
            eq(architectureWorkspace.repositoryId, run.source.sourceCodeRepository.id),
            isNull(architectureWorkspace.currentRevision),
          );
          const workspace = tx
            .select({ id: architectureWorkspace.id })
            .from(architectureWorkspace)
            .where(binding)
            .get();
          if (!workspace) throw new StaleExtraction();
          let publicationId: string | null = null;
          if (map !== null) {
            WorkspacePersistenceMapperSqlite.decodeStartingMap(map);
            publicationId = randomUUID();
            tx.insert(repositoryMapPublication)
              .values({
                id: publicationId,
                runId: run.runId,
                commit: run.source.commit,
                graphDigest: graph,
                coverageDigest: coverage,
                payload: map,
                createdAt: now,
              })
              .run();
            if (
              tx
                .update(architectureWorkspace)
                .set({
                  currentRevision: run.source.commit,
                  version: sql`${architectureWorkspace.version}+1`,
                })
                .where(binding)
                .run().changes !== 1
            )
              throw new StaleExtraction();
          }
          if (
            tx
              .update(repositoryExtraction)
              .set({
                publicationId,
                scopes,
                completedAt: now,
                leaseToken: null,
                leaseExpiresAt: null,
              })
              .where(this.active(lease))
              .run().changes !== 1
          )
            throw new StaleExtraction();
          return true;
        },
        { behavior: 'immediate' },
      );
    } catch (error) {
      if (error instanceof StaleExtraction) return false;
      throw error;
    }
  }

  private active(lease: ExtractionLease) {
    return and(
      eq(repositoryExtraction.runId, lease.indexed.run.runId),
      eq(repositoryExtraction.registryDigest, lease.indexed.registry),
      eq(repositoryExtraction.leaseToken, lease.fence),
      gt(repositoryExtraction.leaseExpiresAt, Date.now()),
      isNull(repositoryExtraction.completedAt),
    );
  }
}
