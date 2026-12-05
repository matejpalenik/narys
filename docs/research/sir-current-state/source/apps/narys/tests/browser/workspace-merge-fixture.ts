import { IntegrationSourceChecker } from '../../src/feature/architecture/infrastructure/analysis/integration-source-checker';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceRepository } from '../../src/feature/architecture/infrastructure/repositories/workspace-repository-sqlite';
import { SqliteMergePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/merge-publication-writer-sqlite';
import { SqliteMergeStore } from '../../src/feature/architecture/infrastructure/stores/merge-store-sqlite';
import {
  GitHubSignalKind,
  type TrackedIntegration,
} from '../../src/feature/architecture/domain/integration';
import {
  createFlaskJsonComparisonSource,
  FLASK_JSON_AFTER_REVISION,
} from '../fixtures/flask-json-comparison';
import { FLASK_JSON_REVISION } from '../fixtures/flask-json-area';

const followUpRevision = '1'.repeat(40);
const pullRequestUrl = 'https://github.com/pallets/flask/pull/4692';
const recordedRationale =
  'Let applications select their JSON implementation. Potential performance improvement is a recorded motivation.';

const architecturalMerge: TrackedIntegration = {
  revisions: { before: FLASK_JSON_REVISION, after: FLASK_JSON_AFTER_REVISION },
  attribution: {
    kind: 'pull-request',
    number: 4692,
    title: 'Add JSON provider interface',
    url: pullRequestUrl,
  },
  branch: 'main',
  committedAt: '2022-06-05T21:00:00.000Z',
  records: [{ source: 'PR #4692', text: recordedRationale, url: pullRequestUrl }],
};

const unrelatedMerge: TrackedIntegration = {
  revisions: { before: FLASK_JSON_AFTER_REVISION, after: followUpRevision },
  attribution: { kind: 'branch', reason: 'No matching pull request.' },
  branch: 'main',
  committedAt: '2022-06-05T22:00:00.000Z',
  records: [],
};

/** Publishes checked source through the real SQLite lease and publication contract. */
export class WorkspaceMergeFixture {
  constructor(
    private readonly workspaceId: string,
    private readonly databasePath: string,
  ) {}

  /** Queues the comparison with the attribution GitHub has established so far. */
  queue(attribution: 'branch' | 'pull-request' = 'pull-request'): void {
    const database = SqliteDatabase.open(this.databasePath);
    try {
      const store = new SqliteMergeStore(database.db);
      const now = Date.now();
      store.recordDelivery(
        {
          kind: GitHubSignalKind.branchPush,
          workspaceId: this.workspaceId,
          repositoryId: 'pallets/flask',
          installationId: '123',
          deliveryId: 'browser-flask-merge-' + attribution,
          branch: 'main',
          revisions: { before: FLASK_JSON_REVISION, after: followUpRevision },
          forced: false,
        },
        now,
      );
      const lease = store.claimScan(this.workspaceId, now);
      if (
        !lease ||
        !store.finishScan(
          lease,
          {
            frontier: followUpRevision,
            integrations: [
              attribution === 'pull-request'
                ? architecturalMerge
                : {
                    ...architecturalMerge,
                    attribution: { kind: 'branch', reason: 'GitHub association is pending.' },
                    records: [],
                  },
            ],
          },
          now,
        )
      ) {
        throw new Error('The browser fixture could not enqueue the Flask comparison.');
      }
    } finally {
      database.close();
    }
  }

  /** Queues a tracked-branch update with the exact same selected source. */
  queueUnrelated(): void {
    const database = SqliteDatabase.open(this.databasePath);
    try {
      const store = new SqliteMergeStore(database.db);
      const now = Date.now();
      store.recordDelivery(
        {
          kind: GitHubSignalKind.branchPush,
          workspaceId: this.workspaceId,
          repositoryId: 'pallets/flask',
          installationId: '123',
          deliveryId: 'browser-flask-unrelated-delivery',
          branch: 'main',
          revisions: unrelatedMerge.revisions,
          forced: false,
        },
        now,
      );
      const lease = store.claimScan(this.workspaceId, now);
      if (
        !lease ||
        !store.finishScan(
          lease,
          {
            frontier: followUpRevision,
            integrations: [unrelatedMerge],
          },
          now,
        )
      ) {
        throw new Error('The browser fixture could not enqueue the unrelated merge.');
      }
    } finally {
      database.close();
    }
  }

  /** Advances an actual checked result while the browser remains on the same URL. */
  async publish(): Promise<void> {
    const database = SqliteDatabase.open(this.databasePath);
    try {
      const store = new SqliteMergeStore(database.db);
      const loaded = new SqliteWorkspaceRepository(database.db).load(this.workspaceId);
      const lease = store.claimAnalysis(this.workspaceId, Date.now());
      if (!loaded || !lease) throw new Error('No merge analysis is ready for the browser fixture.');
      const source = createFlaskJsonComparisonSource();
      const unrelated = lease.integration.revisions.after === followUpRevision;
      const analysis = await new IntegrationSourceChecker().compare({
        ...source,
        before: unrelated ? source.after : source.before,
        after: unrelated ? { ...source.after, revision: followUpRevision } : source.after,
        workspaceId: this.workspaceId,
        selectedPath: lease.path,
      });
      const transition = loaded.aggregate.acceptIntegration(lease.integration.revisions, analysis);
      if (!transition) throw new Error('Invalid comparison in the browser fixture.');
      const result = new SqliteMergePublicationWriter(database.db).commitPublication({
        lease,
        transition,
        expectedVersion: loaded.version,
        now: Date.now(),
        ...(unrelated
          ? {}
          : {
              presentation: {
                entry: {
                  id: lease.id,
                  revisions: lease.integration.revisions,
                  attribution: lease.integration.attribution,
                  roots: { before: 'root', after: 'root' },
                },
                changes: analysis.changes,
                responsibilityChanges: analysis.responsibilityChanges,
                affectedBehavior: analysis.affectedBehavior,
                rationale:
                  lease.integration.attribution.kind === 'pull-request'
                    ? {
                        kind: 'recorded' as const,
                        summary: recordedRationale,
                        source: 'PR #4692',
                        url: pullRequestUrl,
                      }
                    : { kind: 'missing' as const },
                deployment: { kind: 'unconfirmed' as const },
              },
            }),
      });
      if (result !== 'saved')
        throw new Error('Could not publish the browser comparison: ' + result);
    } finally {
      database.close();
    }
  }
}
