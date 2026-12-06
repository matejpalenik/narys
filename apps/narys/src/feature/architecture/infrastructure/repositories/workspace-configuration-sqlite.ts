import { and, eq, gt, sql } from 'drizzle-orm';
import type { WorkspaceConfigurationStore } from '../../application/configure-canonical-workspace';
import type { AccessGrant } from '@narys/workspace/architecture/application/workspace-access';
import {
  WorkspaceConfiguration,
  type ConfigureWorkspaceState,
} from '../../domain/workspace-configuration';
import { session } from '@narys/workspace/architecture/infrastructure/access/schema-auth-sqlite';
import type { NarysDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  workspaceGrant,
} from '@narys/workspace/architecture/infrastructure/adapters/sqlite/canonical-schema-sqlite';

/** Persists repository setup, the bootstrap grant, and initial canonical work atomically. */
export class SqliteWorkspaceConfiguration implements WorkspaceConfigurationStore {
  constructor(private readonly db: NarysDatabase) {}

  load(workspaceId: string): ConfigureWorkspaceState | undefined {
    const row = this.db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .get();
    if (row === undefined) return undefined;
    const { selectedPath, trackedBranch, ...repository } = row;
    const state = WorkspaceConfiguration.decode({
      ...repository,
      path: selectedPath,
      ...(trackedBranch === null ? {} : { trackedBranch }),
    });
    if (state === undefined) throw new Error('Persisted workspace configuration is invalid.');
    return state;
  }

  save(state: ConfigureWorkspaceState, actor: AccessGrant): 'saved' | 'conflict' | 'denied' {
    if (
      actor.role !== 'maintainer' ||
      actor.workspaceId !== state.id ||
      actor.repositoryId !== state.repositoryId ||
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
          .where(eq(architectureWorkspace.id, state.id))
          .get();
        if (exists !== undefined) {
          const grant = transaction
            .select({ role: workspaceGrant.role })
            .from(workspaceGrant)
            .where(
              and(
                eq(workspaceGrant.workspaceId, state.id),
                eq(workspaceGrant.userId, actor.userId),
              ),
            )
            .get();
          return grant?.role === 'maintainer' ? 'conflict' : 'denied';
        }
        transaction
          .insert(architectureWorkspace)
          .values({
            id: state.id,
            repositoryId: state.repositoryId,
            repositoryOwner: state.repositoryOwner,
            repositoryName: state.repositoryName,
            repositoryUrl: state.repositoryUrl,
            selectedPath: state.path,
            trackedBranch: state.trackedBranch ?? null,
            initialRevision: state.initialRevision,
            configuredBy: actor.userId,
            version: 1,
            createdAt: now,
          })
          .run();
        transaction
          .insert(workspaceGrant)
          .values({
            workspaceId: state.id,
            userId: actor.userId,
            role: 'maintainer',
            createdAt: now,
          })
          .run();
        transaction.run(sql`INSERT INTO sir_worker_job
          (workspace_id, revision_identifier, created_at, next_attempt_at)
          VALUES (${state.id}, ${state.initialRevision}, ${now}, ${now})`);
        return 'saved';
      },
      { behavior: 'immediate' },
    );
  }
}
