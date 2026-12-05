import { extractionDigest } from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { it } from 'vitest';
import { RepositoryExtraction } from '../../src/feature/architecture/application/repository-analysis';
import type {
  ExtractionScope,
  InvestigationAssignment,
  InvestigationProgress,
  TaskAttempt,
} from '../../src/feature/architecture/application/extraction-ports';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryCoverageEntry,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryInventoryEntry,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import {
  session,
  user,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';

const digest = extractionDigest('coverage fixture');
const commit = 'a'.repeat(40);
const now = Date.now();
const repository = {
  id: 'example/witness',
  owner: 'example',
  name: 'witness',
  url: 'https://github.com/example/witness',
};
const range = (path: string, startByte: number, endByte: number) => ({
  path,
  startByte,
  endByte,
  fileSha256: digest,
});
const access = {
  userId: 'owner',
  sessionId: 'session',
  role: 'maintainer',
  bootstrapMaintainer: false,
  workspaceId: 'workspace',
  repositoryId: repository.id,
  repositoryVerifiedAt: now,
  sessionExpiresAt: now + 60_000,
} as const;

function openScenario(name: string, paths: readonly string[]) {
  const directory = mkdtempSync(join(tmpdir(), 'narys-range-coverage-'));
  const path = join(directory, name + '.sqlite');
  SqliteMigrations.apply(path);
  const dbHandle = SqliteDatabase.open(path);
  const db = dbHandle.db;
  db.insert(architectureWorkspace)
    .values({
      id: 'workspace',
      repositoryId: repository.id,
      repositoryOwner: repository.owner,
      repositoryName: repository.name,
      repositoryUrl: repository.url,
      selectedPath: '.',
      initialRevision: commit,
      trackedBranch: 'main',
      configuredBy: 'owner',
      createdAt: now,
    })
    .run();
  db.insert(user).values({ id: 'owner', email: 'owner@example.test', name: 'Owner' }).run();
  db.insert(session)
    .values({
      id: 'session',
      token: 'token-for-disposable-test',
      userId: 'owner',
      expiresAt: new Date(access.sessionExpiresAt),
      updatedAt: new Date(now),
    })
    .run();
  db.insert(workspaceGrant)
    .values({ workspaceId: 'workspace', userId: 'owner', role: 'maintainer', createdAt: now })
    .run();
  db.insert(repositoryAnalysisRun)
    .values({
      id: 'run',
      workspaceId: 'workspace',
      commit,
      status: AnalysisScopeStatus.Checked,
      phase: AnalysisPhase.Index,
      nextAttemptAt: now,
      inventoryDigest: digest,
      indexDigest: digest,
      coverage: [],
    })
    .run();
  db.insert(repositoryInventoryEntry)
    .values(
      paths.map((path) => ({
        runId: 'run',
        path,
        parent: '',
        mode: '100644' as const,
        objectId: commit,
      })),
    )
    .run();
  const store = new SqliteExtractionStore(db);
  const read = new SqliteWorkspaceReadAdapter(db);
  const initialLease = store.lease(now, digest);
  assert(initialLease);
  assert.equal(
    store.save(
      initialLease,
      [
        {
          id: 'project',
          label: 'Project',
          root: '.',
          index: digest,
          pendingPaths: paths,
          status: AnalysisScopeStatus.Queued,
          phase: AnalysisPhase.Selection,
          reason: null,
          attempt: null,
          records: null,
          sessionId: null,
          turnId: null,
          deadline: 0,
          investigationProgress: {
            version: 3,
            plan: digest,
            ordinal: 0,
            sourceOffset: 0,
            firstGap: null,
            initialGap: null,
          },
        },
      ],
      now,
    ),
    true,
  );
  return {
    db,
    store,
    read,
    close() {
      dbHandle.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

interface ChildOutcome {
  readonly id: string;
  readonly assignment: InvestigationAssignment;
  readonly projectStatus: ExtractionScope['status'];
  readonly childStatus: ExtractionScope['status'];
  readonly nextProgress: Pick<InvestigationProgress, 'ordinal' | 'sourceOffset'> &
    Partial<InvestigationProgress>;
  readonly reason: string;
  readonly continuation?: NonNullable<ExtractionScope['continuedInvestigations']>[number];
  readonly dispositions: NonNullable<ExtractionScope['dispositions']>;
  readonly pathCoverage: NonNullable<ExtractionScope['pathCoverage']>;
}
function saveChild(store: SqliteExtractionStore, details: ChildOutcome) {
  const lease = store.lease(now, digest);
  assert(lease);
  const project = lease.scopes?.[0];
  assert(project?.investigationProgress);
  const attempt: TaskAttempt = {
    run: lease.indexed.run,
    scopeId: details.id,
    taskId: details.id,
    attemptId: details.id,
    mode: 'extract',
    request: digest,
    submissionKey: details.id,
    selection: digest,
    sourceComplete: true,
    investigation: details.assignment,
  };
  assert.equal(
    store.saveInvestigation({
      lease,
      project,
      nextDueAt: now,
      scopes: [
        {
          ...project,
          status: details.projectStatus,
          phase: AnalysisPhase.Verification,
          reason: details.reason,
          investigationProgress: { ...project.investigationProgress, ...details.nextProgress },
        },
      ],
      outcome: {
        ...project,
        status: details.childStatus,
        phase: AnalysisPhase.Verification,
        reason: details.reason,
        attempt,
        dispositions: details.dispositions,
        pathCoverage: details.pathCoverage,
        ...(details.continuation && { continuedInvestigations: [details.continuation] }),
      },
    }),
    true,
  );
}

it('keeps the terminal path and reason independent of an earlier continuation', () => {
  const mixed = openScenario('mixed', ['a.ts', 'b.ts']);
  try {
    const continuation = {
      kind: 'continuation',
      key: 'continue-a',
      seed: 'a.ts',
      paths: ['a.ts'],
    } as const;
    saveChild(mixed.store, {
      id: 'mixed',
      assignment: {
        projectScopeId: 'project',
        ordinal: 0,
        sourceOffset: 0,
        nextSourceOffset: 2,
        exhausted: true,
        ownedPaths: ['a.ts', 'b.ts'],
        gaps: [],
        seeds: [
          { id: 'a', path: 'a.ts' },
          { id: 'b', path: 'b.ts' },
        ],
      },
      projectStatus: AnalysisScopeStatus.Queued,
      childStatus: AnalysisScopeStatus.Unresolved,
      nextProgress: { ordinal: 1, sourceOffset: 2, followUps: [continuation] },
      reason: 'incomplete-source-proof',
      continuation,
      dispositions: [
        { seedId: 'a', kind: 'pending', reason: 'tool-budget' },
        { seedId: 'b', kind: 'gap', reason: 'incomplete-source-proof' },
      ],
      pathCoverage: [
        {
          path: 'a.ts',
          phase: AnalysisPhase.Extraction,
          status: AnalysisScopeStatus.Unexamined,
          reason: 'tool-budget',
        },
        {
          path: 'b.ts',
          phase: AnalysisPhase.Verification,
          status: AnalysisScopeStatus.Unresolved,
          reason: 'incomplete-source-proof',
        },
      ],
    });
    const result = mixed.read.read({ access, query: { kind: 'summary' } });
    const gap = result?.repositoryAnalysis?.firstMap?.scopes.find(({ id }) =>
      id.startsWith('mixed:coverage:'),
    );
    const members = mixed.read
      .read({ access, query: { kind: 'coverage-paths', commit, groupId: gap?.id ?? 'missing' } })
      ?.coveragePaths?.entries.map(({ path }) => path);
    assert.deepEqual(members, ['b.ts']);
    assert(gap);
    assert.equal(gap.reason, 'incomplete-source-proof');
    assert.equal(gap.phase, AnalysisPhase.Verification);
  } finally {
    mixed.close();
  }
});

it('retains the first range gap when the tail of the same file is checked', () => {
  const split = openScenario('split', ['large.ts']);
  try {
    saveChild(split.store, {
      id: 'first-range',
      assignment: {
        projectScopeId: 'project',
        ordinal: 0,
        sourceOffset: 0,
        nextSourceOffset: 0,
        nextSourceByteOffset: 400_000,
        exhausted: false,
        ownedPaths: ['large.ts'],
        gaps: [],
        ranges: [range('large.ts', 0, 400_000)],
        seeds: [{ id: 'first', path: 'large.ts' }],
      },
      projectStatus: AnalysisScopeStatus.Queued,
      childStatus: AnalysisScopeStatus.Unresolved,
      nextProgress: {
        ordinal: 1,
        sourceOffset: 0,
        sourceByteOffset: 400_000,
        firstGap: 'incomplete-source-proof',
      },
      reason: 'incomplete-source-proof',
      dispositions: [{ seedId: 'first', kind: 'gap', reason: 'incomplete-source-proof' }],
      pathCoverage: [
        {
          path: 'large.ts',
          phase: AnalysisPhase.Verification,
          status: AnalysisScopeStatus.Unresolved,
          reason: 'incomplete-source-proof',
        },
      ],
    });
    saveChild(split.store, {
      id: 'second-range',
      assignment: {
        projectScopeId: 'project',
        ordinal: 1,
        sourceOffset: 0,
        nextSourceOffset: 1,
        exhausted: true,
        ownedPaths: ['large.ts'],
        gaps: [],
        ranges: [range('large.ts', 400_000, 700_000)],
        seeds: [{ id: 'second', path: 'large.ts' }],
      },
      projectStatus: AnalysisScopeStatus.Unresolved,
      childStatus: AnalysisScopeStatus.Checked,
      reason: 'incomplete-source-proof',
      nextProgress: { ordinal: 2, sourceOffset: 1, sourceByteOffset: 700_000 },
      dispositions: [{ seedId: 'second', kind: 'checked' }],
      pathCoverage: [],
    });
    const scopes = split.db.select().from(repositoryExtraction).get()?.scopes;
    const storedPathGroups = split.db.select().from(repositoryCoverageEntry).all();
    const receipts = split.db.select().from(repositoryExtractionInvestigation).all();
    const view = split.read.read({ access, query: { kind: 'summary' } })?.repositoryAnalysis
      ?.firstMap?.scopes;
    assert.equal(receipts[0]?.outcome.dispositions?.[0]?.kind, 'gap');
    assert.equal(scopes?.[0]?.status, AnalysisScopeStatus.Unresolved);
    assert(view?.some(({ reason }) => reason === 'incomplete-source-proof'));
    assert.equal(storedPathGroups.length, 1);
  } finally {
    split.close();
  }
});

it('keeps the primary byte cursor after an expired continuation', async () => {
  const expiry = openScenario('expiry', ['large.ts']);
  try {
    const followUp = {
      kind: 'continuation',
      key: 'continue-large-first',
      seed: 'large.ts',
      paths: ['large.ts'],
    } as const;
    const time = Date.now();
    const lease = expiry.store.lease(time, digest);
    assert(lease);
    const scope = lease.scopes?.[0];
    assert(scope?.investigationProgress);
    const preparation = {
      plan: digest,
      ordinal: 1,
      sourceOffset: 0,
      windowEnd: 1,
      sourceCount: 1,
      followUpKey: followUp.key,
      read: { kind: 'follow-up', path: 'large.ts', seed: 'large.ts' },
    } as const;
    assert(
      expiry.store.save(
        lease,
        [
          {
            ...scope,
            status: AnalysisScopeStatus.Running,
            deadline: time - 1,
            retryAt: 0,
            investigationProgress: {
              ...scope.investigationProgress,
              ordinal: 1,
              sourceOffset: 0,
              sourceByteOffset: 400_000,
              followUps: [followUp],
              preparation,
            },
          },
        ],
        time,
      ),
    );
    const unexpected = () => Promise.reject(new Error('Unexpected worker effect.'));
    const worker = new RepositoryExtraction({
      store: expiry.store,
      remote: { reserve: unexpected, start: unexpected, observe: unexpected },
      protocol: {
        expirePreparation: (_run, scope) =>
          Promise.resolve(scope.investigationProgress?.preparation),
        plan: unexpected,
        prepare: unexpected,
        acceptSelection: unexpected,
        check: unexpected,
        compose: unexpected,
      },
      artifacts: { read: unexpected, write: unexpected },
      registry: digest,
    });
    assert.equal(
      (await worker.runDueWork({ now: time, signal: new AbortController().signal })).kind,
      'processed',
    );
    const stored = expiry.db.select().from(repositoryExtraction).get()?.scopes?.[0];
    const receipts = expiry.db.select().from(repositoryExtractionInvestigation).all();
    assert.equal(receipts[0]?.outcome.reason, 'scope-deadline');
    assert.equal(stored?.investigationProgress?.sourceOffset, 0);
    assert.equal(stored?.investigationProgress?.sourceByteOffset, 400_000);
  } finally {
    expiry.close();
  }
});
