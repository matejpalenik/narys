import { PgDialect } from 'drizzle-orm/pg-core';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { spawnSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { ExtractionPhase } from '../../../worker/src/feature/semantic-model/domain/extraction-run';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { CanonicalPublicationFixture } from '../support/canonical-publication-fixture';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { StaleSnapshotPublication } from '@narys/shared/workspace-publication/domain/workspace-model-head';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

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

describe('PostgreSQL canonical snapshot publication', () => {
  it('keeps an independent comparison visible while the preceding interval is being recovered', async () => {
    const database = await PostgresTestDatabase.create();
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
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES (${workspace.id}, ${workspace.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', 'main', ${workspace.revision}, 'owner', 1)`);
      const store = new PostgresSirStore(db, schema);
      const jobs = new PostgresSirJobs(db, store);
      const discovery = new PostgresIntegrationDiscoveryStore(db);
      const complete = async (revision: string, value: number, now: number) => {
        const job = await jobs.claim(workspace.id, now);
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
        await jobs.publish(job, snapshot, declarations, now, extraction, evidence);
        return declarations.snapshotId;
      };

      await jobs.synchronize(workspace, 10);
      const initial = await complete(workspace.revision, 1, 10);
      const firstScan = await discovery.claimScan(workspace.id, 20);
      if (firstScan === undefined) throw new Error('Missing first branch scan');
      expect(
        await discovery.finishScan(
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
      await jobs.synchronize(workspace, 20);
      const retrying = await jobs.claim(workspace.id, 20);
      if (retrying?.revision !== earlier) throw new Error('Missing earlier analysis lease');

      const due = await PostgresQuery.first<{ now: number }>(
        db,
        sql`SELECT next_scan_at::float8 AS now FROM merge_scan WHERE workspace_id = ${workspace.id}`,
      );
      if (due === undefined) throw new Error('Missing next branch scan');
      const now = due.now;
      const secondScan = await discovery.claimScan(workspace.id, now);
      if (secondScan === undefined) throw new Error('Missing later branch scan');
      expect(
        await discovery.finishScan(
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
      await jobs.defer(retrying, null, now);
      await jobs.synchronize(workspace, now);
      const final = await complete(later, 3, now);
      const headAfterPublication = (await store.active(workspace.id))?.snapshotId;
      const before = await complete(pullBase, 1, now);
      const after = await complete(pullHead, 3, now);
      expect(await jobs.compareNext(workspace.id)).toBe(true);
      await jobs.synchronize(workspace, now);

      const independent = {
        comparison: { baseline: before, target: after, changes: [{ kind: 'modified' }] },
      };
      expect(await store.comparisons(workspace.id)).toMatchObject([independent]);
      expect(headAfterPublication).toBe(initial);
      expect((await store.active(workspace.id))?.snapshotId).toBe(initial);

      const recoveryAt = now + 5_000;
      const recovered = await complete(earlier, 2, recoveryAt);
      await jobs.synchronize(workspace, recoveryAt);
      expect((await store.active(workspace.id))?.snapshotId).toBe(initial);
      expect(await jobs.compareNext(workspace.id)).toBe(true);
      await jobs.synchronize(workspace, recoveryAt);
      expect((await store.active(workspace.id))?.snapshotId).toBe(final);
      const earlierPair: unknown = expect.objectContaining({
        baseline: initial,
        target: recovered,
      });
      const laterPair: unknown = expect.objectContaining({ baseline: before, target: after });
      expect(await store.comparisons(workspace.id)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ comparison: earlierPair }),
          expect.objectContaining({ comparison: laterPair }),
        ]),
      );
      expect(await jobs.compareNext(workspace.id)).toBe(false);
    } finally {
      await database.close();
    }
  });

  it('exports the exact completed revision and leaves an unknown revision without an output file', async () => {
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const snapshot = await PublicationCandidate.forOrigin(origin);
    const root = mkdtempSync(join(tmpdir(), 'narys-export-test-'));
    const fixture = await PostgresTestDatabase.create();
    const { connectionString: databaseUrl } = fixture;
    const output = join(root, 'snapshot.sir.json');
    const missing = join(root, 'missing.sir.json');
    try {
      const database = PostgresDatabase.open(databaseUrl);
      try {
        await database.db.execute(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
          VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
            'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
        const store = new PostgresSirStore(database.db, schema);
        const jobs = new PostgresSirJobs(database.db, store);
        await jobs.synchronize({ id: 'workspace', ...origin }, 10);
        const job = await jobs.claim('workspace', 10);
        if (job === undefined) throw new Error('Missing fixture lease');
        const { extraction, evidence } = CanonicalPublicationFixture.admitted(
          job,
          snapshot,
          inventory,
        );
        await jobs.publish(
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
        await database.close();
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
            env: { ...process.env, DATABASE_URL: databaseUrl, NARYS_WORKSPACE_ID: 'workspace' },
            encoding: 'utf8',
            timeout: 12_000,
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
      await fixture.close();
      rmSync(root, { force: true, recursive: true });
    }
  }, 30_000);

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
    const fixture = await PostgresTestDatabase.create();
    try {
      const { db } = fixture;
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
      const store = new PostgresSirStore(db, schema);
      const jobs = new PostgresSirJobs(db, store);
      await jobs.synchronize({ id: 'workspace', ...origin }, 10);
      const expired = await jobs.claim('workspace', 10);
      const expiry = (
        await PostgresQuery.first<{ expiry: number }>(
          db,
          sql`SELECT lease_expires_at::float8 AS expiry FROM sir_worker_job`,
        )
      )?.expiry;
      if (expired === undefined || typeof expiry !== 'number')
        throw new Error('Missing fixture lease');
      const before = CanonicalPublicationFixture.admitted(expired, admitted, inventory);
      await expect(
        jobs.publish(expired, admitted, declarations, expiry, before.extraction, before.evidence),
      ).rejects.toThrow(/lease/i);
      const replacement = await jobs.claim('workspace', expiry);
      if (replacement === undefined) throw new Error('Missing replacement lease');
      const after = CanonicalPublicationFixture.admitted(replacement, admitted, inventory);
      await expect(
        jobs.publish(
          expired,
          admitted,
          declarations,
          expiry + 1,
          before.extraction,
          before.evidence,
        ),
      ).rejects.toThrow(/lease/i);
      expect(await store.active('workspace')).toBeUndefined();
      expect(await store.find('workspace', snapshotId)).toBeUndefined();
      await db.execute(sql`CREATE FUNCTION fail_publication() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'forced completion failure'; END; $$`);
      await db.execute(sql`CREATE TRIGGER fail_job_completion BEFORE UPDATE OF state ON sir_worker_job
        FOR EACH ROW WHEN (NEW.state = 'complete') EXECUTE FUNCTION fail_publication()`);
      const cause: unknown = expect.objectContaining({ message: 'forced completion failure' });
      await expect(
        jobs.publish(
          replacement,
          admitted,
          declarations,
          expiry + 1,
          after.extraction,
          after.evidence,
        ),
      ).rejects.toThrow(expect.objectContaining({ cause }));
      expect(await store.active('workspace')).toBeUndefined();
      expect(await store.find('workspace', snapshotId)).toBeUndefined();
      expect(await jobs.snapshot('workspace', origin.revision)).toBeUndefined();
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Admitted);
      await db.execute(sql`DROP TRIGGER fail_job_completion ON sir_worker_job`);
      const preparations = vi.spyOn(PostgresQuery, 'insertRows');
      await jobs.publish(
        replacement,
        admitted,
        declarations,
        expiry + 2,
        after.extraction,
        after.evidence,
      );
      const assertionInserts = preparations.mock.calls.filter(([, statement]) =>
        /INSERT INTO sir_assertion\s*\(/u.test(new PgDialect().sqlToQuery(statement).sql),
      );
      preparations.mockRestore();
      expect(assertionInserts).toHaveLength(1);
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Published);
      expect((await store.active('workspace'))?.snapshotId).toBe(snapshotId);
      expect(await jobs.snapshot('workspace', origin.revision)).toBe(snapshotId);
    } finally {
      await fixture.close();
    }
  });

  it('advances the head atomically, rejects stale publication and isolates workspace reads', async () => {
    const first = { repository: 'repository-1', revision: 'git:aaaa' };
    const second = { repository: 'repository-1', revision: 'git:bbbb' };
    const [old, latest] = await Promise.all([
      PublicationCandidate.forOrigin(first),
      PublicationCandidate.forOrigin(second),
    ]);
    const fixture = await PostgresTestDatabase.create();
    try {
      const { db } = fixture;
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         initial_revision, configured_by, created_at)
        VALUES ('workspace-1','repository-1','sample','repository','https://github.com/sample/repository','.',${first.revision},'owner',1),
          ('workspace-2','repository-1','sample','repository','https://github.com/sample/repository','.',${first.revision},'owner',1)`);
      const store = new PostgresSirStore(db, schema);
      const initial = await store.request('workspace-1', first);
      expect(await store.active('workspace-1')).toBeUndefined();
      await store.publish(initial, old);
      await store.publish(initial, old);
      const next = await store.request('workspace-1', second);
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      await expect(store.publish(initial, old)).rejects.toThrow(StaleSnapshotPublication);
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      await db.execute(sql`CREATE FUNCTION fail_publication() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'forced publication failure'; END; $$`);
      await db.execute(sql`CREATE TRIGGER fail_head_update BEFORE UPDATE OF active_snapshot_pk ON sir_workspace_head
        FOR EACH ROW EXECUTE FUNCTION fail_publication()`);
      const cause: unknown = expect.objectContaining({ message: 'forced publication failure' });
      await expect(store.publish(next, latest)).rejects.toThrow(expect.objectContaining({ cause }));
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      expect(await store.find('workspace-1', latest.serialize().snapshotId)).toBeUndefined();
      await db.execute(sql`DROP TRIGGER fail_head_update ON sir_workspace_head`);
      await store.publish(next, latest);
      const canonical = latest.serialize();
      const restored = await store.active('workspace-1');
      expect(restored?.snapshotId).toBe(canonical.snapshotId);
      expect(await store.find('workspace-1', canonical.snapshotId)).toBe(restored);
      expect(Object.isFrozen(restored)).toBe(true);
      expect(Object.isFrozen(restored?.records[0]?.identity)).toBe(true);
      expect(Object.isFrozen(restored?.provenance.facts[0]?.supports)).toBe(true);
      expect(await store.find('workspace-2', canonical.snapshotId)).toBeUndefined();
      expect(
        await store.record('workspace-1', canonical.snapshotId, canonical.sourceRevisionId),
      ).toEqual(canonical.records[0]);
    } finally {
      await fixture.close();
    }
  });

  it.each([
    ['the reader connection', 'local'],
    ['a second connection', 'external'],
    ['a second connection during selection', 'concurrent'],
  ] as const)(
    'revalidates a restored snapshot after a write from %s',
    async (_description, timing) => {
      const fixture = await PostgresTestDatabase.create();
      const reader = fixture.database;
      const writer = timing === 'local' ? reader : PostgresDatabase.open(fixture.connectionString);
      try {
        const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
        await reader.db.execute(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
          VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
            'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
        const store = new PostgresSirStore(reader.db, schema);
        const snapshot = await PublicationCandidate.forOrigin(origin);
        const { snapshotId, sourceRevisionId } = snapshot.serialize();
        await store.publish(await store.request('workspace', origin), snapshot);

        // Simulate damage to a sealed row in this disposable database.
        await writer.db.execute(sql`DROP TRIGGER sir_record_sealed_payload ON sir_record`);
        const restored = await store.active('workspace');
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
        expect(await store.sceneRequest('workspace', snapshotId, scene.sceneId)).toEqual(
          scene.request,
        );
        expect(await store.active('workspace')).toBe(restored);
        expect((await reads.initial(grant))?.sceneId).toBe(scene.sceneId);
        expect(await store.find('workspace', snapshotId)).toBe(restored);

        const changePayload = async () =>
          await writer.db.execute(sql`UPDATE sir_record
          SET payload = jsonb_set(payload::jsonb, '{descriptiveName}', '"changed outside publication"'::jsonb)::json
          WHERE record_id = ${sourceRevisionId}`);
        if (timing === 'concurrent') {
          const first = PostgresQuery.first.bind(PostgresQuery);
          const selection = vi
            .spyOn(PostgresQuery, 'first')
            .mockImplementationOnce(async (tx, query) => {
              // Commit the out-of-band edit after the read transaction starts, before it selects a snapshot.
              await changePayload();
              return first(tx, query);
            });
          try {
            await expect(store.find('workspace', snapshotId)).rejects.toThrow(
              'Stored canonical snapshot digest does not match',
            );
          } finally {
            selection.mockRestore();
          }
        } else {
          await changePayload();
          await expect(store.find('workspace', snapshotId)).rejects.toThrow(
            'Stored canonical snapshot digest does not match',
          );
        }
      } finally {
        if (writer !== reader) await writer.close();
        await fixture.close();
      }
    },
  );
});
