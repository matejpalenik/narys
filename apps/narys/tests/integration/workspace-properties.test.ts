import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WorkspaceAccess,
  WorkspaceRole,
} from '../../src/feature/architecture/application/workspace-access';
import type { AnalysisLease } from '../../src/feature/architecture/application/workspace-ports';
import { WorkspaceQueries } from '../../src/feature/architecture/application/workspace-queries';
import { ArchitectureWorkspace } from '../../src/feature/architecture/domain/architecture-workspace';
import {
  ObservationStatus,
  type SourceEvidence,
  type StartingMap,
} from '../../src/feature/architecture/domain/observations';
import { BetterAuthWorkspaceAccessStore } from '../../src/feature/architecture/infrastructure/access/access-store-better-auth-sqlite';
import {
  account,
  session,
  user,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import { GitHubAuth } from '../../src/feature/architecture/infrastructure/access/session-better-auth';
import {
  SqliteDatabase,
  type NarysDatabase,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import {
  analysisJob,
  architecturePublication,
  architectureWorkspace,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import {
  leaseDurationMs,
  SqliteAnalysisJobs,
} from '../../src/feature/architecture/infrastructure/stores/job-store-sqlite';
import { SqliteWorkspacePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite';
import { StarterSettings } from '../fixtures/starter-settings';

const workspaceId = 'fixture-one';
const otherWorkspaceId = 'fixture-two';
const revision = '1'.repeat(40);
const otherRevision = '2'.repeat(40);
const path = 'src/convert.ts';
const repositoryId = 'narys-fixture/source';
const repositoryUrl = 'https://github.com/narys-fixture/source';
const userId = 'fixture-user';
const sessionId = 'fixture-session';
const githubAccountId = '10001';
const now = 1_800_000_000_000;

const evidence: SourceEvidence = {
  workspaceId,
  scopeId: 'root',
  claimId: 'fixture-call',
  revision,
  path,
  startLine: 1,
  endLine: 1,
  excerpt: 'function convert(value: string) { return Number(value); }',
  url: `${repositoryUrl}/blob/${revision}/${path}#L1-L1`,
};

/** Configures through the real writer and obtains a checked synthetic source observation. */
function configure(database: NarysDatabase, id = workspaceId): StartingMap {
  const aggregate = ArchitectureWorkspace.configure({
    id,
    repositoryId,
    repositoryOwner: 'narys-fixture',
    repositoryName: 'source',
    repositoryUrl,
    path,
    initialRevision: revision,
    configuredBy: userId,
  });
  if (aggregate === undefined) throw new Error('Invalid verification fixture workspace.');
  database
    .insert(user)
    .values({ id: userId, name: 'Fixture user', email: 'fixture@example.test' })
    .onConflictDoNothing()
    .run();
  database
    .insert(session)
    .values({
      id: sessionId,
      userId,
      token: 'fixture-token',
      expiresAt: new Date(now + 300_000),
      updatedAt: new Date(now),
    })
    .onConflictDoNothing()
    .run();
  database
    .insert(account)
    .values({
      id: 'fixture-account',
      accountId: githubAccountId,
      providerId: 'github',
      userId,
      updatedAt: new Date(now),
    })
    .onConflictDoNothing()
    .run();
  const saved = new SqliteWorkspacePublicationWriter(database).saveConfiguration({
    aggregate,
    expectedVersion: 0,
    actor: {
      workspaceId: id,
      repositoryId,
      sessionId,
      userId,
      bootstrapMaintainer: true,
      role: WorkspaceRole.maintainer,
      sessionExpiresAt: now + 300_000,
      repositoryVerifiedAt: now,
    },
  });
  expect(saved).toBe('saved');

  const map = aggregate.publishStartingMap({
    revision,
    observations: [
      {
        id: evidence.claimId,
        scopeId: evidence.scopeId,
        title: 'Conversion calls Number',
        description: 'The synthetic convert function calls Number.',
        status: ObservationStatus.supported,
        evidence: { ...evidence, workspaceId: id },
      },
    ],
    elements: [
      {
        id: 'convert',
        scopeId: evidence.scopeId,
        name: 'convert',
        responsibility: 'Input conversion',
        evidenceClaimId: evidence.claimId,
      },
      {
        id: 'number',
        scopeId: evidence.scopeId,
        name: 'Number',
        responsibility: 'Numeric interpretation',
        evidenceClaimId: evidence.claimId,
      },
    ],
    relationships: [
      {
        id: 'convert-number',
        scopeId: evidence.scopeId,
        sourceElementId: 'convert',
        targetElementId: 'number',
        kind: 'calls',
        evidenceClaimId: evidence.claimId,
      },
    ],
  });
  if (map === undefined) throw new Error('Invalid verification fixture observation.');
  return map;
}

/** Obtains the real job store lease at the controlled time. */
function lease(database: NarysDatabase): AnalysisLease {
  const acquired = new SqliteAnalysisJobs(database).leaseDue(Date.now(), workspaceId);
  if (acquired === undefined) throw new Error('Expected a due verification fixture job.');
  return acquired;
}

/** Captures both protected write targets and the publication observed by a database reader. */
function publicationState(database: NarysDatabase) {
  return {
    publications: database.select().from(architecturePublication).all(),
    workspaces: database.select().from(architectureWorkspace).all(),
    jobs: database.select().from(analysisJob).all(),
  };
}

/** Creates a persisted session and previously checked upstream repository grant for the fixture. */
function signedInQueries(
  database: NarysDatabase,
  databasePath: string,
  bootstrap = false,
): WorkspaceQueries {
  const accessStore = new BetterAuthWorkspaceAccessStore({
    database,
    auth: GitHubAuth.create({ environment: StarterSettings.create(databasePath), database }),
    headers: new Headers(),
  });
  accessStore.rememberVerification({ sessionId, repositoryId, verifiedAt: now });

  return new WorkspaceQueries({
    access: new WorkspaceAccess({
      store: accessStore,
      github: {
        verify: () => {
          throw new Error('This bounded check starts with a fresh cached verification.');
        },
      },
      bootstrapGitHubIds: new Set(bootstrap ? [githubAccountId] : []),
      now: Date.now,
    }),
    readPort: new SqliteWorkspaceReadAdapter(database),
  });
}

const observationQuery = {
  kind: 'observation',
  context: { kind: 'map', commit: revision },
  scopeId: evidence.scopeId,
  target: { kind: 'change', id: evidence.claimId },
} as const;

let directory: string;
let databasePath: string;
let connection: SqliteDatabase;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  directory = mkdtempSync(join(tmpdir(), 'narys-workspace-properties-'));
  databasePath = join(directory, 'workspace.sqlite');
  SqliteMigrations.apply(databasePath);
  connection = SqliteDatabase.open(databasePath);
});

afterEach(() => {
  connection.close();
  rmSync(directory, { recursive: true, force: true });
  vi.useRealTimers();
});

describe('PROP-001 revision-bound disclosure', () => {
  it('returns only the selected workspace, scope, claim and revision', async () => {
    const { db } = connection;
    const transition = configure(db);
    configure(db, otherWorkspaceId);
    expect(
      new SqliteWorkspacePublicationWriter(db).commitPublication({
        transition,
        expectedVersion: 1,
        lease: lease(db),
      }),
    ).toBe('saved');
    const queries = signedInQueries(db, databasePath);
    for (const wrongWorkspace of [false, true]) {
      for (const wrongScope of [false, true]) {
        for (const wrongClaim of [false, true]) {
          for (const wrongRevision of [false, true]) {
            const result = await queries.read({
              sessionId,
              workspaceId: wrongWorkspace ? otherWorkspaceId : workspaceId,
              query: {
                ...observationQuery,
                scopeId: wrongScope ? 'other-scope' : observationQuery.scopeId,
                target: {
                  ...observationQuery.target,
                  id: wrongClaim ? 'other-claim' : observationQuery.target.id,
                },
                context: {
                  ...observationQuery.context,
                  commit: wrongRevision ? otherRevision : revision,
                },
              },
            });
            expect(result).toMatchObject({
              kind: 'workspace',
              observation:
                wrongWorkspace || wrongScope || wrongClaim || wrongRevision
                  ? { kind: 'unavailable' }
                  : { evidence },
            });
          }
        }
      }
    }
  });

  const mismatchedEvidence = [
    ['workspaceId', otherWorkspaceId],
    ['scopeId', 'other-scope'],
    ['claimId', 'other-claim'],
    ['revision', otherRevision],
  ] as const;

  it.each(mismatchedEvidence)(
    'withholds an excerpt with a mismatched stored %s',
    async (key, value) => {
      const { db } = connection;
      const transition = configure(db);
      const queries = signedInQueries(db, databasePath);

      // Leave the current pointer unset to isolate the exact-revision lookup from aggregate restoration.
      // This row simulates a structurally valid but mis-bound publication from a damaged write path.
      db.insert(architecturePublication)
        .values({
          workspaceId,
          revision,
          createdAt: now,
          payload: {
            ...transition,
            observations: transition.observations.map((observation) => ({
              ...observation,
              evidence: { ...evidence, [key]: value },
            })),
          },
        })
        .run();

      await expect(
        queries.read({ sessionId, workspaceId, query: observationQuery }),
      ).resolves.toMatchObject({
        kind: 'workspace',
        observation: { kind: 'unavailable' },
      });
    },
  );

  it.each([false, true])(
    'denies a revoked role with bootstrap allowlist membership set to %s',
    async (bootstrap) => {
      const { db } = connection;
      const transition = configure(db);
      expect(
        new SqliteWorkspacePublicationWriter(db).commitPublication({
          transition,
          expectedVersion: 1,
          lease: lease(db),
        }),
      ).toBe('saved');
      const queries = signedInQueries(db, databasePath, bootstrap);
      const request = { sessionId, workspaceId, query: observationQuery };
      await expect(queries.read(request)).resolves.toMatchObject({
        kind: 'workspace',
        observation: { evidence },
      });

      db.delete(workspaceGrant).where(eq(workspaceGrant.workspaceId, workspaceId)).run();
      await expect(queries.read(request)).resolves.toEqual({ kind: 'denied' });
    },
  );

  it('rechecks the local role in the same snapshot used to read protected source', async () => {
    const { db } = connection;
    const transition = configure(db);
    expect(
      new SqliteWorkspacePublicationWriter(db).commitPublication({
        transition,
        expectedVersion: 1,
        lease: lease(db),
      }),
    ).toBe('saved');
    await expect(
      signedInQueries(db, databasePath).read({
        sessionId,
        workspaceId,
        query: observationQuery,
      }),
    ).resolves.toMatchObject({ observation: { evidence } });

    const read = new SqliteWorkspaceReadAdapter(db);
    const authorized = {
      workspaceId,
      repositoryId,
      sessionId,
      userId,
      role: WorkspaceRole.maintainer,
      bootstrapMaintainer: false,
      sessionExpiresAt: now + 300_000,
      repositoryVerifiedAt: now,
    };
    db.delete(workspaceGrant).where(eq(workspaceGrant.workspaceId, workspaceId)).run();
    expect(read.read({ access: authorized, query: observationQuery })).toBeUndefined();
  });

  it('denies an expired session while the repository check is still fresh', async () => {
    const { db } = connection;
    configure(db);
    const queries = signedInQueries(db, databasePath);
    db.update(session)
      .set({ expiresAt: new Date(now) })
      .where(eq(session.id, sessionId))
      .run();
    await expect(
      queries.read({ sessionId, workspaceId, query: observationQuery }),
    ).resolves.toEqual({ kind: 'denied' });
  });
});

describe('PROP-002 atomic starting publication', () => {
  it('cannot publish after the lease expires or another worker replaces its token', () => {
    const { db } = connection;
    const transition = configure(db);
    const oldLease = lease(db);
    const writer = new SqliteWorkspacePublicationWriter(db);
    vi.setSystemTime(now + leaseDurationMs);

    const expired = publicationState(db);
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: oldLease })).toBe(
      'lease-lost',
    );
    expect(publicationState(db)).toEqual(expired);

    const newLease = lease(db);
    expect(newLease.token).not.toBe(oldLease.token);
    const replaced = publicationState(db);
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: oldLease })).toBe(
      'lease-lost',
    );
    expect(publicationState(db)).toEqual(replaced);
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: newLease })).toBe(
      'saved',
    );
  });

  it('cannot publish from a stale workspace version even with a current lease', () => {
    const { db } = connection;
    const transition = configure(db);
    const activeLease = lease(db);
    db.update(architectureWorkspace)
      .set({ version: 2 })
      .where(eq(architectureWorkspace.id, workspaceId))
      .run();
    const writer = new SqliteWorkspacePublicationWriter(db);
    const unchanged = publicationState(db);
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: activeLease })).toBe(
      'conflict',
    );
    expect(publicationState(db)).toEqual(unchanged);
    expect(writer.commitPublication({ transition, expectedVersion: 2, lease: activeLease })).toBe(
      'saved',
    );
  });

  it('cannot publish a different workspace’s transition using a current lease', () => {
    const { db } = connection;
    configure(db);
    const transition = configure(db, otherWorkspaceId);
    const activeLease = lease(db);
    const unchanged = publicationState(db);
    expect(
      new SqliteWorkspacePublicationWriter(db).commitPublication({
        transition,
        expectedVersion: 1,
        lease: activeLease,
      }),
    ).toBe('conflict');
    expect(publicationState(db)).toEqual(unchanged);
  });

  it('rolls back staged evidence and the map pointer before job completion, then recovers once after reopening', () => {
    const { db } = connection;
    const transition = configure(db);
    signedInQueries(db, databasePath);
    const activeLease = lease(db);
    const initial = publicationState(db);
    db.run(
      sql.raw(`
      CREATE TRIGGER interrupt_starting_publication
      BEFORE UPDATE OF status ON analysis_job
      WHEN NEW.status = 'complete'
        AND EXISTS (
          SELECT 1 FROM architecture_workspace
          JOIN architecture_publication ON architecture_publication.workspace_id = architecture_workspace.id
            AND architecture_publication.revision = architecture_workspace.current_revision
          WHERE architecture_workspace.id = OLD.workspace_id
        )
      BEGIN
        SELECT RAISE(ABORT, 'fixture interruption after map and pointer writes');
      END
    `),
    );

    expect(() =>
      new SqliteWorkspacePublicationWriter(db).commitPublication({
        transition,
        expectedVersion: 1,
        lease: activeLease,
      }),
    ).toThrow('fixture interruption after map and pointer writes');
    expect(publicationState(db)).toEqual(initial);
    connection.close();
    connection = SqliteDatabase.open(databasePath);
    const reopened = connection.db;
    expect(publicationState(reopened)).toEqual(initial);
    const read = new SqliteWorkspaceReadAdapter(reopened);
    const access = {
      workspaceId,
      repositoryId,
      sessionId,
      userId,
      role: WorkspaceRole.maintainer,
      bootstrapMaintainer: false,
      sessionExpiresAt: now + 300_000,
      repositoryVerifiedAt: now,
    };
    expect(read.read({ access, query: observationQuery })).toMatchObject({
      map: { status: 'building' },
      observation: { kind: 'unavailable' },
    });

    reopened.run(sql.raw('DROP TRIGGER interrupt_starting_publication'));
    vi.setSystemTime(now + leaseDurationMs);
    const recoveryLease = lease(reopened);
    const writer = new SqliteWorkspacePublicationWriter(reopened);
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: recoveryLease })).toBe(
      'saved',
    );

    const completed = publicationState(reopened);
    expect(completed.publications).toHaveLength(1);
    expect(completed.jobs).toMatchObject([
      { status: 'complete', leaseToken: null, leaseExpiresAt: null },
    ]);
    expect(completed.workspaces).toMatchObject([{ currentRevision: revision, version: 2 }]);
    expect(
      read.read({
        access: { ...access, repositoryVerifiedAt: Date.now() },
        query: observationQuery,
      }),
    ).toMatchObject({
      map: { status: 'published', commit: revision },
      observation: { evidence },
    });
    expect(writer.commitPublication({ transition, expectedVersion: 1, lease: recoveryLease })).toBe(
      'lease-lost',
    );
    expect(new SqliteAnalysisJobs(reopened).leaseDue(Date.now(), workspaceId)).toBeUndefined();
    expect(publicationState(reopened)).toEqual(completed);
  });
});
