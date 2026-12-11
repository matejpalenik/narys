import { and, eq, gt, sql } from 'drizzle-orm';
import type { WorkspaceConfigurationStore } from '../../application/configure-canonical-workspace';
import type { AccessGrant } from '@narys/shared/architecture';
import {
  WorkspaceConfiguration,
  type ConfigureWorkspaceState,
} from '../../domain/workspace-configuration';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { session } from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import {
  PostgresDatabase,
  type NarysDatabase,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import {
  architectureWorkspace,
  workspaceGrant,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/canonical-schema-postgres';

/** Persists repository setup, the bootstrap grant, and initial canonical work atomically. */
export class PostgresWorkspaceConfiguration implements WorkspaceConfigurationStore {
  readonly #db: NarysDatabase;

  public constructor(db: NarysDatabase) {
    this.#db = db;
  }

  public async load(workspaceId: string): Promise<ConfigureWorkspaceState | undefined> {
    const [row] = await this.#db
      .select()
      .from(architectureWorkspace)
      .where(eq(architectureWorkspace.id, workspaceId))
      .limit(1);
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

  public async save(
    state: ConfigureWorkspaceState,
    actor: AccessGrant,
  ): Promise<'saved' | 'conflict' | 'denied'> {
    if (
      actor.role !== 'maintainer' ||
      actor.workspaceId !== state.id ||
      actor.repositoryId !== state.repositoryId ||
      actor.bootstrapMaintainer !== true
    )
      return 'denied';

    return PostgresDatabase.transaction(this.#db, async (transaction) => {
      await PostgresQuery.lockWorkspace(transaction, state.id);
      const now = Date.now();
      if (actor.sessionExpiresAt <= now || now - actor.repositoryVerifiedAt >= 60_000)
        return 'denied';
      const [currentSession] = await transaction
        .select({ id: session.id })
        .from(session)
        .where(
          and(
            eq(session.id, actor.sessionId),
            eq(session.userId, actor.userId),
            gt(session.expiresAt, new Date(now)),
          ),
        )
        .limit(1)
        .for('share');
      if (currentSession === undefined) return 'denied';

      const [exists] = await transaction
        .select({ id: architectureWorkspace.id })
        .from(architectureWorkspace)
        .where(eq(architectureWorkspace.id, state.id))
        .limit(1);
      if (exists !== undefined) {
        const [grant] = await transaction
          .select({ role: workspaceGrant.role })
          .from(workspaceGrant)
          .where(
            and(eq(workspaceGrant.workspaceId, state.id), eq(workspaceGrant.userId, actor.userId)),
          )
          .limit(1);
        return grant?.role === 'maintainer' ? 'conflict' : 'denied';
      }
      await transaction.insert(architectureWorkspace).values({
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
      });
      await transaction.insert(workspaceGrant).values({
        workspaceId: state.id,
        userId: actor.userId,
        role: 'maintainer',
        createdAt: now,
      });
      await transaction.execute(sql`INSERT INTO sir_worker_job
          (workspace_id, revision_identifier, created_at, next_attempt_at)
          VALUES (${state.id}, ${state.initialRevision}, ${now}, ${now})`);
      return 'saved';
    });
  }
}
