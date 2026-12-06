import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '@narys/workspace/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteIntegrationDiscoveryStore } from '@narys/workspace/architecture/infrastructure/stores/integration-discovery-sqlite';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import { ExtractionPhase } from '../../../worker/src/feature/semantic-model/domain/extraction-run';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { CanonicalPublicationFixture } from '../support/canonical-publication-fixture';
import { SirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { StaleSnapshotPublication } from '@narys/workspace/semantic-model/domain/workspace-model-head';
import { SqliteSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const root = new URL('../../../../packages/sir/', import.meta.url);
const schema = new SirSnapshotSchema();
const inventory = CanonicalIdentity.sha256('publication fixture inventory');

class PublicationCandidate {
  static async forOrigin(
    origin: SourceOrigin,
    bytes = Buffer.from('export function entry() { return 1; }'),
  ): Promise<SirSnapshot> {
    const path = 'example.ts';
    const structure = new TypeScriptSirAnalysis().extract({
      origin,
      files: [{ path, bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const draft = CanonicalPublicationFixture.withArchitecture(structure, origin, path, bytes);
    return SirSnapshot.admit(
      draft,
      { primary: origin, dependencies: [], source: { read: () => bytes } },
      { verify: () => Promise.resolve() },
      { verify: () => Promise.resolve() },
    );
  }
}

describe('SQLite canonical snapshot publication', () => {
  it('keeps an independent comparison visible while the preceding interval is being recovered', async () => {
    const root = mkdtempSync(join(tmpdir(), 'narys-contiguous-publication-'));
    const path = join(root, 'narys.sqlite');
    SqliteMigrations.apply(path);
    const database = SqliteDatabase.open(path);
    try {
      const { db } = database;
      const workspace = {
        id: 'workspace',
        repository: 'sample/repository',
        revision: 'a'.repeat(40),
      };
      const earlier = 'b'.repeat(40);
      const later = 'c'.repeat(40);
      const pullBase = 'd'.repeat(40);
      const pullHead = 'e'.repeat(40);
      const committedAt = '2026-12-05T00:00:00Z';
      db.run(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES (${workspace.id}, ${workspace.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', 'main', ${workspace.revision}, 'owner', 1)`);
      const store = new SqliteSirStore(db, schema);
      const jobs = new SqliteSirJobs(db, store);
      const discovery = new SqliteIntegrationDiscoveryStore(db);
      const complete = async (revision: string, value: number, now: number) => {
        const job = jobs.claim(workspace.id, now);
        if (job?.revision !== revision) throw new Error('Expected work for the pinned revision');
        const origin = { repository: workspace.repository, revision };
        const bytes = Buffer.from(`export function entry() { return ${value}; }`);
        const snapshot = await PublicationCandidate.forOrigin(origin, bytes);
        const declarations = SirRevisionDeclarations.collect(
          snapshot.serialize(),
          new Map([['example.ts', bytes]]),
        );
        const { extraction, evidence } = CanonicalPublicationFixture.admitted(
          job,
          snapshot,
          inventory,
        );
        jobs.publish(job, snapshot, declarations, now, extraction, evidence);
        return declarations.snapshotId;
      };

      jobs.synchronize(workspace, 10);
      const initial = await complete(workspace.revision, 1, 10);
      const firstScan = discovery.claimScan(workspace.id, 20);
      if (firstScan === undefined) throw new Error('Missing first branch scan');
      expect(
        discovery.finishScan(
          firstScan,
          {
            frontier: earlier,
            integrations: [
              {
                branch: 'main',
                committedAt,
                records: [],
                revisions: { before: workspace.revision, after: earlier },
                attribution: {
                  kind: 'branch',
                  reason: 'GitHub verified the first-parent interval.',
                },
              },
            ],
          },
          20,
        ),
      ).toBe(true);
      jobs.synchronize(workspace, 20);
      const retrying = jobs.claim(workspace.id, 20);
      if (retrying?.revision !== earlier) throw new Error('Missing earlier analysis lease');

      const due = db.get<{ now: number }>(
        sql`SELECT next_scan_at AS now FROM merge_scan WHERE workspace_id = ${workspace.id}`,
      );
      if (due === undefined) throw new Error('Missing next branch scan');
      const now = due.now;
      const secondScan = discovery.claimScan(workspace.id, now);
      if (secondScan === undefined) throw new Error('Missing later branch scan');
      expect(
        discovery.finishScan(
          secondScan,
          {
            frontier: later,
            integrations: [
              {
                branch: 'main',
                committedAt,
                records: [],
                revisions: { before: earlier, after: later },
                comparisonRevisions: { before: pullBase, after: pullHead },
                attribution: {
                  kind: 'pull-request',
                  number: 2,
                  title: 'Update the capability',
                  url: 'https://github.com/sample/repository/pull/2',
                },
              },
            ],
          },
          now,
        ),
      ).toBe(true);
      jobs.defer(retrying, null, now);
      jobs.synchronize(workspace, now);
      const final = await complete(later, 3, now);
      const headAfterPublication = store.active(workspace.id)?.snapshotId;
      const before = await complete(pullBase, 1, now);
      const after = await complete(pullHead, 3, now);
      expect(jobs.compareNext(workspace.id)).toBe(true);
      jobs.synchronize(workspace, now);

      const independent = {
        comparison: { baseline: before, target: after, changes: [{ kind: 'modified' }] },
      };
      expect(store.comparisons(workspace.id)).toMatchObject([independent]);
      expect(headAfterPublication).toBe(initial);
      expect(store.active(workspace.id)?.snapshotId).toBe(initial);

      const recoveryAt = now + 5_000;
      const recovered = await complete(earlier, 2, recoveryAt);
      jobs.synchronize(workspace, recoveryAt);
      expect(store.active(workspace.id)?.snapshotId).toBe(initial);
      expect(jobs.compareNext(workspace.id)).toBe(true);
      jobs.synchronize(workspace, recoveryAt);
      expect(store.active(workspace.id)?.snapshotId).toBe(final);
      const earlierPair: unknown = expect.objectContaining({
        baseline: initial,
        target: recovered,
      });
      const laterPair: unknown = expect.objectContaining({ baseline: before, target: after });
      expect(store.comparisons(workspace.id)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ comparison: earlierPair }),
          expect.objectContaining({ comparison: laterPair }),
        ]),
      );
      expect(jobs.compareNext(workspace.id)).toBe(false);
    } finally {
      database.close();
      rmSync(root, { force: true, recursive: true });
    }
  });

  it('exports the exact completed revision and leaves an unknown revision without an output file', async () => {
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const snapshot = await PublicationCandidate.forOrigin(origin);
    const root = mkdtempSync(join(tmpdir(), 'narys-export-test-'));
    const databasePath = join(root, 'narys.sqlite');
    const output = join(root, 'snapshot.sir.json');
    const missing = join(root, 'missing.sir.json');
    try {
      SqliteMigrations.apply(databasePath);
      const database = SqliteDatabase.open(databasePath);
      try {
        database.db.run(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
          VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
            'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
        const store = new SqliteSirStore(database.db, schema);
        const jobs = new SqliteSirJobs(database.db, store);
        jobs.synchronize({ id: 'workspace', ...origin }, 10);
        const job = jobs.claim('workspace', 10);
        if (job === undefined) throw new Error('Missing fixture lease');
        const { extraction, evidence } = CanonicalPublicationFixture.admitted(
          job,
          snapshot,
          inventory,
        );
        jobs.publish(
          job,
          snapshot,
          {
            snapshotId: snapshot.serialize().snapshotId,
            repository: origin.repository,
            completeness: 'partial',
            records: [],
          },
          11,
          extraction,
          evidence,
        );
      } finally {
        database.close();
      }

      const worker = fileURLToPath(new URL('../../../worker/', import.meta.url));
      const exportRevision = (revision: string, destination: string) =>
        spawnSync(
          process.execPath,
          [
            '--import',
            'tsx',
            'scripts/export-sir.ts',
            '--revision',
            revision,
            '--output',
            destination,
          ],
          {
            cwd: worker,
            env: { ...process.env, DATABASE_PATH: databasePath, NARYS_WORKSPACE_ID: 'workspace' },
            encoding: 'utf8',
          },
        );
      const result = exportRevision(origin.revision, output);
      expect(result.stderr).toEqual('');
      expect(result.status).toBe(0);
      expect(CanonicalIdentity.serialize(schema.decode(readFileSync(output, 'utf8')))).toBe(
        CanonicalIdentity.serialize(snapshot.serialize()),
      );
      const absent = exportRevision('b'.repeat(40), missing);
      expect(absent.status).toBe(1);
      expect(absent.stderr).toMatch(/no completed extraction/i);
      expect(existsSync(missing)).toBe(false);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  it('rejects expired and replaced worker leases and rolls back if job completion fails', async () => {
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const admitted = await PublicationCandidate.forOrigin(origin);
    const snapshotId = admitted.serialize().snapshotId;
    const declarations = {
      snapshotId,
      repository: origin.repository,
      completeness: 'partial' as const,
      records: [],
    };
    const sqlite = new Database(':memory:');
    try {
      const migrations = new URL(
        '../../../../packages/workspace/src/feature/architecture/infrastructure/migrations/sqlite/',
        import.meta.url,
      );
      for (const migration of [
        '0000_workspace.sql',
        '0001_canonical_semantic_model.sql',
        '0002_canonical_job_outcome.sql',
      ])
        sqlite.exec(readFileSync(new URL(migration, migrations), 'utf8'));
      sqlite
        .prepare(
          `
        INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', ?, 'sample', 'repository', 'https://github.com/sample/repository',
          '.', 'main', ?, 'owner', 1)
      `,
        )
        .run(origin.repository, origin.revision);
      const db = drizzle(sqlite);
      const store = new SqliteSirStore(db, schema);
      const jobs = new SqliteSirJobs(db, store);
      jobs.synchronize({ id: 'workspace', ...origin }, 10);
      const expired = jobs.claim('workspace', 10);
      const expiry: unknown = sqlite
        .prepare('SELECT lease_expires_at FROM sir_worker_job')
        .pluck()
        .get();
      if (expired === undefined || typeof expiry !== 'number')
        throw new Error('Missing fixture lease');
      const before = CanonicalPublicationFixture.admitted(expired, admitted, inventory);
      expect(() =>
        jobs.publish(expired, admitted, declarations, expiry, before.extraction, before.evidence),
      ).toThrow(/lease/i);
      const replacement = jobs.claim('workspace', expiry);
      if (replacement === undefined) throw new Error('Missing replacement lease');
      const after = CanonicalPublicationFixture.admitted(replacement, admitted, inventory);
      expect(() =>
        jobs.publish(
          expired,
          admitted,
          declarations,
          expiry + 1,
          before.extraction,
          before.evidence,
        ),
      ).toThrow(/lease/i);
      expect(store.active('workspace')).toBeUndefined();
      expect(store.find('workspace', snapshotId)).toBeUndefined();
      sqlite.exec(`CREATE TEMP TRIGGER fail_job_completion BEFORE UPDATE OF state ON sir_worker_job
        WHEN NEW.state = 'complete' BEGIN SELECT RAISE(ABORT, 'forced completion failure'); END`);
      const cause: unknown = expect.objectContaining({ message: 'forced completion failure' });
      expect(() =>
        jobs.publish(
          replacement,
          admitted,
          declarations,
          expiry + 1,
          after.extraction,
          after.evidence,
        ),
      ).toThrow(expect.objectContaining({ cause }));
      expect(store.active('workspace')).toBeUndefined();
      expect(store.find('workspace', snapshotId)).toBeUndefined();
      expect(jobs.snapshot('workspace', origin.revision)).toBeUndefined();
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Admitted);
      sqlite.exec('DROP TRIGGER fail_job_completion');
      const preparations = vi.spyOn(sqlite, 'prepare');
      jobs.publish(
        replacement,
        admitted,
        declarations,
        expiry + 2,
        after.extraction,
        after.evidence,
      );
      const assertionInserts = preparations.mock.calls.filter(([statement]) =>
        /INSERT INTO sir_assertion\s*\(/u.test(statement),
      );
      preparations.mockRestore();
      expect(assertionInserts).toHaveLength(2);
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Published);
      expect(store.active('workspace')?.snapshotId).toBe(snapshotId);
      expect(jobs.snapshot('workspace', origin.revision)).toBe(snapshotId);
    } finally {
      sqlite.close();
    }
  });

  it('advances the head atomically, rejects stale publication and isolates workspace reads', async () => {
    const first = { repository: 'repository-1', revision: 'git:aaaa' };
    const second = { repository: 'repository-1', revision: 'git:bbbb' };
    const [old, latest] = await Promise.all([
      PublicationCandidate.forOrigin(first),
      PublicationCandidate.forOrigin(second),
    ]);
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(
        'CREATE TABLE architecture_workspace (id TEXT PRIMARY KEY, repository_id TEXT NOT NULL) STRICT',
      );
      sqlite.exec(
        "INSERT INTO architecture_workspace VALUES ('workspace-1','repository-1'),('workspace-2','repository-1')",
      );
      sqlite.exec(readFileSync(new URL('persistence/schema.sql', root), 'utf8'));
      const store = new SqliteSirStore(drizzle(sqlite), schema);
      const initial = store.request('workspace-1', first);
      expect(store.active('workspace-1')).toBeUndefined();
      store.publish(initial, old);
      store.publish(initial, old);
      const next = store.request('workspace-1', second);
      expect(store.active('workspace-1')?.snapshotId).toBe(old.serialize().snapshotId);
      expect(() => store.publish(initial, old)).toThrow(StaleSnapshotPublication);
      expect(store.active('workspace-1')?.snapshotId).toBe(old.serialize().snapshotId);
      sqlite.exec(`CREATE TEMP TRIGGER fail_head_update BEFORE UPDATE OF active_snapshot_pk ON sir_workspace_head
        BEGIN SELECT RAISE(ABORT, 'forced publication failure'); END`);
      const cause: unknown = expect.objectContaining({ message: 'forced publication failure' });
      expect(() => store.publish(next, latest)).toThrow(expect.objectContaining({ cause }));
      expect(store.active('workspace-1')?.snapshotId).toBe(old.serialize().snapshotId);
      expect(store.find('workspace-1', latest.serialize().snapshotId)).toBeUndefined();
      sqlite.exec('DROP TRIGGER fail_head_update');
      store.publish(next, latest);
      const canonical = latest.serialize();
      const restored = store.active('workspace-1');
      expect(restored?.snapshotId).toBe(canonical.snapshotId);
      expect(store.find('workspace-1', canonical.snapshotId)).toBe(restored);
      expect(Object.isFrozen(restored)).toBe(true);
      expect(Object.isFrozen(restored?.records[0]?.identity)).toBe(true);
      expect(Object.isFrozen(restored?.provenance.facts[0]?.supports)).toBe(true);
      expect(store.find('workspace-2', canonical.snapshotId)).toBeUndefined();
      expect(store.record('workspace-1', canonical.snapshotId, canonical.sourceRevisionId)).toEqual(
        canonical.records[0],
      );
    } finally {
      sqlite.close();
    }
  });

  it.each([
    ['the reader connection', 'local'],
    ['a second connection', 'external'],
    ['a second connection during selection', 'concurrent'],
  ] as const)(
    'revalidates a restored snapshot after a write from %s',
    async (_description, timing) => {
      const directory = mkdtempSync(join(tmpdir(), 'narys-sealed-read-'));
      const path = join(directory, 'narys.sqlite');
      SqliteMigrations.apply(path);
      const reader = SqliteDatabase.open(path);
      const writer = timing === 'local' ? reader : SqliteDatabase.open(path);
      try {
        const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
        reader.db.run(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
          VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
            'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
        const store = new SqliteSirStore(reader.db, schema);
        const snapshot = await PublicationCandidate.forOrigin(origin);
        const { snapshotId, sourceRevisionId } = snapshot.serialize();
        store.publish(store.request('workspace', origin), snapshot);

        // Simulate damage to a sealed row in this disposable database.
        writer.db.$client.exec('DROP TRIGGER sir_record_sealed_update');
        const restored = store.active('workspace');
        expect(restored?.snapshotId).toBe(snapshotId);
        const reads = new SirWorkspaceReads(new ProjectionWire(), store);
        const grant = {
          workspaceId: 'workspace',
          repositoryId: origin.repository,
          sessionId: 'viewer-session',
          userId: 'viewer',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        const scene = await reads.initial(grant);
        if (scene === undefined) throw new Error('Expected the active projection');
        expect(store.sceneRequest('workspace', snapshotId, scene.sceneId)).toEqual(scene.request);
        expect(store.active('workspace')).toBe(restored);
        expect((await reads.initial(grant))?.sceneId).toBe(scene.sceneId);
        expect(store.find('workspace', snapshotId)).toBe(restored);

        const changePayload = () =>
          writer.db.run(sql`UPDATE sir_record
          SET payload = json_set(payload, '$.descriptiveName', 'changed outside publication')
          WHERE record_id = ${sourceRevisionId}`);
        const get = reader.db.get.bind(reader.db);
        const selection =
          timing === 'concurrent'
            ? vi.spyOn(reader.db, 'get').mockImplementationOnce((query) => {
                const result = get(query);
                changePayload();
                return result;
              })
            : undefined;
        if (selection === undefined) changePayload();
        try {
          expect(() => store.find('workspace', snapshotId)).toThrow(
            'Stored canonical snapshot digest does not match',
          );
        } finally {
          selection?.mockRestore();
        }
      } finally {
        if (writer !== reader) writer.close();
        reader.close();
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );
});
