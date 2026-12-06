import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import {
  session,
  user,
} from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import { GitHubSignalKind } from '@narys/shared/architecture/domain/integration';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresWorkspaceConfiguration } from '../../src/feature/architecture/infrastructure/repositories/workspace-configuration-postgres';
import { WorkspaceConfiguration } from '../../src/feature/architecture/domain/workspace-configuration';
import { PostgresTestDatabase } from '../support/postgres-test-database';

it('commits one setup, one work lease and one durable receipt across independent pools', async () => {
  const fixture = await PostgresTestDatabase.create();
  const competing = PostgresDatabase.open(fixture.connectionString);
  try {
    const { db } = fixture;
    const now = Date.now();
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const actor: AccessGrant = {
      sessionId: 'session',
      userId: 'user',
      workspaceId: 'workspace',
      repositoryId: origin.repository,
      bootstrapMaintainer: true,
      role: 'maintainer',
      sessionExpiresAt: now + 60_000,
      repositoryVerifiedAt: now,
    };
    await db
      .insert(user)
      .values({ id: actor.userId, name: 'Fixture Owner', email: 'owner@example.test' });
    await db.insert(session).values({
      id: actor.sessionId,
      userId: actor.userId,
      token: 'fixture-token',
      updatedAt: new Date(now),
      expiresAt: new Date(actor.sessionExpiresAt),
    });
    const state = WorkspaceConfiguration.decode({
      id: actor.workspaceId,
      repositoryId: origin.repository,
      repositoryOwner: 'sample',
      repositoryName: 'repository',
      repositoryUrl: 'https://github.com/sample/repository',
      path: '.',
      trackedBranch: 'main',
      initialRevision: origin.revision,
      configuredBy: actor.userId,
    });
    if (state === undefined) throw new Error('Invalid test workspace configuration.');
    const setup = await Promise.all([
      new PostgresWorkspaceConfiguration(db).save(state, actor),
      new PostgresWorkspaceConfiguration(competing.db).save(state, actor),
    ]);
    expect(setup.sort()).toEqual(['conflict', 'saved']);
    const sideEffects = await db.execute(sql`SELECT
      (SELECT count(*)::int FROM architecture_workspace) AS workspaces,
      (SELECT count(*)::int FROM workspace_grant) AS grants,
      (SELECT count(*)::int FROM sir_worker_job) AS jobs`);
    expect(sideEffects.rows).toEqual([{ workspaces: 1, grants: 1, jobs: 1 }]);

    const schema = new SirSnapshotSchema();
    const jobs = new PostgresSirJobs(db, new PostgresSirStore(db, schema));
    const otherJobs = new PostgresSirJobs(competing.db, new PostgresSirStore(competing.db, schema));
    const due = Date.now();
    await jobs.synchronize({ id: actor.workspaceId, ...origin }, due);
    const claims = await Promise.all([
      jobs.claim(actor.workspaceId, due),
      otherJobs.claim(actor.workspaceId, due),
    ]);
    expect(claims.filter((job) => job !== undefined)).toHaveLength(1);
    const job = claims.find((claim) => claim !== undefined);
    if (job === undefined) throw new Error('No PostgreSQL claim won.');
    await jobs.submitting(job, 'persisted-intent', due);
    await jobs.defer(job, '{"receipt":"persisted"}', due);
    const retried = await otherJobs.claim(actor.workspaceId, due + 5_000);
    expect(retried).toMatchObject({
      revision: origin.revision,
      submission: 'persisted-intent',
      receipt: '{"receipt":"persisted"}',
    });
    expect(retried?.token).not.toBe(job.token);

    const signal = {
      kind: GitHubSignalKind.branchPush,
      workspaceId: actor.workspaceId,
      repositoryId: origin.repository,
      installationId: '10',
      deliveryId: 'once',
      branch: 'main',
      forced: false,
      revisions: { before: origin.revision, after: 'b'.repeat(40) },
    };
    await Promise.all([
      new PostgresIntegrationDiscoveryStore(db).recordDelivery(signal, due),
      new PostgresIntegrationDiscoveryStore(competing.db).recordDelivery(signal, due),
    ]);
    const persisted = await db.execute(sql`SELECT signal FROM github_delivery`);
    expect(persisted.rows).toEqual([{ signal }]);
  } finally {
    await competing.close();
    await fixture.close();
  }
});

it('releases a checked-out client after a connection loss and can run the next transaction', async () => {
  const fixture = await PostgresTestDatabase.create();
  const competing = PostgresDatabase.open(fixture.connectionString);
  try {
    const { db } = fixture;
    await expect(
      PostgresDatabase.transaction(db, async (tx) => {
        const backend = await PostgresQuery.first<{ pid: number }>(
          tx,
          sql`SELECT pg_backend_pid() AS pid`,
        );
        if (backend === undefined) throw new Error('Missing fixture connection PID.');
        // Terminate only the backend reserved by this disposable fixture's transaction.
        await competing.db.execute(sql`SELECT pg_terminate_backend(${backend.pid}, 5000)`);
        await tx.execute(sql`SELECT 1`);
      }),
    ).rejects.toSatisfy(PostgresDatabase.retryable);
    expect(db.$client.totalCount).toBe(0);
    await expect(
      PostgresDatabase.transaction(db, (tx) => PostgresQuery.first(tx, sql`SELECT 1 AS available`)),
    ).resolves.toEqual({ available: 1 });
  } finally {
    await competing.close();
    await fixture.close();
  }
});
