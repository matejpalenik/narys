import { PgDialect } from 'drizzle-orm/pg-core';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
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
import {
  architectureComparisonPolicy,
  legacyArchitectureComparisonPolicy,
} from '@narys/semantic-model/domain/architecture-comparison';
import { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { StaleSnapshotPublication } from '@narys/shared/workspace-publication/domain/workspace-model-head';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

const schema = new SirSnapshotSchema();
const inventory = CanonicalIdentity.sha256('publication fixture inventory');

class PublicationCandidate {
  static async forOrigin(
    origin: SourceOrigin,
    bytes = Buffer.from('export function entry() { return 1; }'),
    systemName?: string,
  ): Promise<SirSnapshot> {
    const path = 'example.ts';
    const structure = new TypeScriptSirAnalysis().extract({
      origin,
      files: [{ path, bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const draft = CanonicalPublicationFixture.withArchitecture(
      structure,
      origin,
      path,
      bytes,
      systemName,
    );
    return SirSnapshot.admit(
      draft,
      { primary: origin, dependencies: [], source: { read: () => bytes } },
      { verify: () => Promise.resolve() },
      { verify: () => Promise.resolve() },
    );
  }
}

describe('PostgreSQL canonical snapshot publication', () => {
  it('keeps the active seal while two corrections compete at the same source revision', async () => {
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const before = await PublicationCandidate.forOrigin(origin);
    const corrected = await PublicationCandidate.forOrigin(
      origin,
      undefined,
      'Repository behavior',
    );
    const beforeId = before.serialize().snapshotId;
    const correctedId = corrected.serialize().snapshotId;
    expect(correctedId).not.toBe(beforeId);
    const fixture = await PostgresTestDatabase.create();
    try {
      await fixture.db.execute(sql`
        INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
          tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
      const store = new PostgresSirStore(fixture.db, schema);
      const jobs = new PostgresSirJobs(fixture.db, store);
      await jobs.synchronize({ id: 'workspace', ...origin }, 10);
      const lease = async (now: number) => {
        const job = await jobs.claim('workspace', now);
        if (job === undefined || job.generation === null)
          throw new Error('Missing publication lease.');
        return job;
      };
      const initial = await lease(10);
      const publish = (job: typeof initial, snapshot: SirSnapshot, now: number) => {
        const admitted = CanonicalPublicationFixture.admitted(job, snapshot, inventory);
        return jobs.publish(
          job,
          snapshot,
          SirRevisionDeclarations.collect(
            snapshot.serialize(),
            new Map([['example.ts', Buffer.from('export function entry() { return 1; }')]]),
          ),
          now,
          admitted.extraction,
          admitted.evidence,
        );
      };
      await publish(initial, before, 11);
      const correction = (expectedGeneration: number) =>
        jobs.requestCorrection(
          {
            workspaceId: 'workspace',
            origin,
            expectedGeneration,
            expectedSnapshotId: beforeId,
          },
          12,
        );
      const first = await correction(initial.generation ?? 0);
      if (first === undefined) throw new Error('Missing first correction generation.');
      const stale = await lease(12);
      expect(await correction(initial.generation ?? 0)).toBeUndefined();
      const second = await correction(first.generation);
      if (second === undefined) throw new Error('Missing superseding correction generation.');
      expect(second.generation).toBe(first.generation + 1);
      expect(await jobs.snapshot('workspace', origin.revision)).toBe(beforeId);
      expect((await store.active('workspace'))?.snapshotId).toBe(beforeId);
      await expect(publish(stale, corrected, 13)).rejects.toThrow(/lease/i);
      expect(await store.find('workspace', correctedId)).toBeUndefined();
      const newest = await lease(13);
      await publish(newest, corrected, 14);
      expect((await store.active('workspace'))?.snapshotId).toBe(correctedId);
      expect(await jobs.snapshot('workspace', origin.revision)).toBe(correctedId);
      expect((await store.find('workspace', beforeId))?.snapshotId).toBe(beforeId);
      const scoped = new PostgresStructureReads(fixture.db, schema);
      const pair = await scoped.architecturePair(
        'workspace',
        undefined,
        ScopedStructureFixture.budget(),
      );
      if (pair.kind !== 'ready') throw new Error('Missing published correction pair.');
      expect(pair.value).toMatchObject({ baseline: beforeId, target: correctedId });
      const legacyPairId = `pair:${'0'.repeat(64)}`;
      await fixture.db.execute(sql`
        INSERT INTO sir_architecture_pair (
          workspace_id, pair_id, integration_id, purpose, baseline_snapshot_id,
          target_snapshot_id, policy_version, result_json
        )
        SELECT workspace_id, ${legacyPairId}, integration_id, purpose, baseline_snapshot_id,
          target_snapshot_id, ${legacyArchitectureComparisonPolicy}, result_json || jsonb_build_object(
            'pairId', ${legacyPairId}::text, 'policyVersion', ${legacyArchitectureComparisonPolicy}::text
          )
        FROM sir_architecture_pair
        WHERE workspace_id = 'workspace' AND pair_id = ${pair.value.pairId}`);
      const legacy = await scoped.architecturePair(
        'workspace',
        legacyPairId,
        ScopedStructureFixture.budget(),
      );
      if (legacy.kind !== 'ready') throw new Error('Missing retained correction pair.');
      expect(legacy.value).toEqual({ ...pair.value, pairId: legacyPairId });
      await expect(
        scoped.architecturePreview('workspace', legacy.value, ScopedStructureFixture.budget()),
      ).resolves.toMatchObject({
        kind: 'ready',
        value: { policyVersion: legacyArchitectureComparisonPolicy, pairId: legacyPairId },
      });
      await expect(
        scoped.architecturePair('workspace', undefined, ScopedStructureFixture.budget()),
      ).resolves.toEqual(pair);
      await expect(
        scoped.architecturePreview('workspace', pair.value, ScopedStructureFixture.budget()),
      ).resolves.toMatchObject({
        kind: 'ready',
        value: {
          policyVersion: architectureComparisonPolicy,
          outcome: 'compared',
          nature: 'same-revision-knowledge',
          purpose: { kind: 'same-revision-correction' },
        },
      });
      await expect(publish(stale, before, 15)).rejects.toThrow(/lease/i);
      expect((await store.active('workspace'))?.snapshotId).toBe(correctedId);

      const requestNext = (expectedGeneration: number, now: number) =>
        jobs.requestCorrection(
          {
            workspaceId: 'workspace',
            origin,
            expectedGeneration,
            expectedSnapshotId: correctedId,
          },
          now,
        );
      const shortly = await requestNext(second.generation, 16);
      if (shortly === undefined) throw new Error('Missing correction with an expiring lease.');
      const expiring = await lease(16);
      await fixture.db.execute(sql`
        UPDATE sir_worker_job SET lease_expires_at = 40
        WHERE workspace_id = 'workspace' AND revision_identifier = ${origin.revision}`);
      const locked = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const holding = fixture.db.transaction(async (tx) => {
        await PostgresQuery.lockWorkspace(tx, 'workspace');
        locked.resolve();
        await release.promise;
      });
      await locked.promise;
      const pending = expect(publish(expiring, before, 17)).rejects.toThrow(/lease/i);
      try {
        await delay(80);
      } finally {
        release.resolve();
      }
      await holding;
      await pending;
      expect((await store.active('workspace'))?.snapshotId).toBe(correctedId);

      const wanted = await requestNext(shortly.generation, 41);
      if (wanted === undefined) throw new Error('Missing correction before frontier advance.');
      const overtaken = await lease(41);
      const discovery = new PostgresIntegrationDiscoveryStore(fixture.db);
      const scan = await discovery.claimScan('workspace', 42);
      if (scan === undefined) throw new Error('Missing branch frontier scan.');
      const frontier = 'b'.repeat(40);
      expect(
        await discovery.finishScan(
          scan,
          {
            frontier,
            integrations: [
              {
                branch: 'main',
                revisions: { before: origin.revision, after: frontier },
                committedAt: '2026-12-05T00:00:00Z',
                records: [],
                attribution: {
                  kind: 'branch',
                  reason: 'GitHub verified the first-parent interval.',
                },
              },
            ],
          },
          42,
        ),
      ).toBe(true);
      await publish(overtaken, before, 43);
      expect((await store.active('workspace'))?.snapshotId).toBe(correctedId);
      expect(await jobs.snapshot('workspace', origin.revision)).toBe(correctedId);
      await expect(
        scoped.architecturePair('workspace', undefined, ScopedStructureFixture.budget()),
      ).resolves.toEqual(pair);
    } finally {
      await fixture.close();
    }
  });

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
      const complete = async (
        revision: string,
        value: number,
        now: number,
        systemName?: string,
      ) => {
        const job = await jobs.claim(workspace.id, now);
        if (job?.revision !== revision) throw new Error('Expected work for the pinned revision');
        const origin = { repository: workspace.repository, revision };
        const bytes = Buffer.from(`export function entry() { return ${value}; }`);
        const snapshot = await PublicationCandidate.forOrigin(origin, bytes, systemName);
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
      const previous = await complete(workspace.revision, 1, 10);
      const desired = await store.desired(workspace.id);
      if (desired === undefined) throw new Error('Missing historical generation.');
      const correction = await jobs.requestCorrection(
        {
          workspaceId: workspace.id,
          origin: { repository: workspace.repository, revision: workspace.revision },
          expectedGeneration: desired.generation,
          expectedSnapshotId: previous,
        },
        11,
      );
      if (correction === undefined) throw new Error('Missing correction for the initial revision.');
      const initial = await complete(workspace.revision, 1, 11, 'Corrected behavior');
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
      const scoped = new PostgresStructureReads(db, schema);
      await expect(
        scoped.architecturePair(workspace.id, undefined, ScopedStructureFixture.budget()),
      ).resolves.toMatchObject({ kind: 'ready', value: { baseline: before, target: after } });
      await expect(
        scoped.architecturePair(
          workspace.id,
          undefined,
          ScopedStructureFixture.budget(),
          'correction',
        ),
      ).resolves.toMatchObject({ kind: 'ready', value: { baseline: previous, target: initial } });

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

  it('keeps a progressing job exclusive and never renews an expired or superseded lease', async () => {
    const fixture = await PostgresTestDatabase.create();
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    try {
      const { db } = fixture;
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', ${origin.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', 'main', ${origin.revision}, 'owner', 1)`);
      const jobs = new PostgresSirJobs(db, new PostgresSirStore(db, schema));
      await jobs.synchronize({ id: 'workspace', ...origin }, 10);
      const job = await jobs.claim('workspace', 10);
      const expiry = async () => {
        const row = await PostgresQuery.first<{ until: number }>(
          db,
          sql`SELECT lease_expires_at::float8 AS until FROM sir_worker_job`,
        );
        if (!row) throw Error('Missing test lease');
        return row.until;
      };
      if (!job) throw Error('No job to renew');
      const first = await expiry();
      expect(await jobs.renew({ ...job, attemptGeneration: 2 }, first - 1)).toBe(false);
      expect(await jobs.renew(job, first - 1)).toBe(true);
      expect(await jobs.claim('workspace', first)).toBeUndefined();
      const renewed = await expiry();
      expect(renewed).toBe(first - 1 + (first - 10));
      expect(await jobs.renew(job, renewed)).toBe(false);
      const replacement = await jobs.claim('workspace', renewed);
      expect(replacement?.token).toBeDefined();
      expect(await jobs.renew(job, renewed + 1)).toBe(false);
      expect(await expiry()).toBe(renewed + (first - 10));
    } finally {
      await fixture.close();
    }
  });

  it('rejects expired and replaced worker leases and rolls back if job completion fails', async () => {
    const origin = { repository: 'sample/repository', revision: 'a'.repeat(40) };
    const bytes = Buffer.from('export function entry() { return 1; }');
    const admitted = await PublicationCandidate.forOrigin(origin, bytes);
    const retained = RetainedSourceEvidence.capture(admitted.serialize(), { read: () => bytes });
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
          retained,
        ),
      ).rejects.toThrow(expect.objectContaining({ cause }));
      expect(await store.active('workspace')).toBeUndefined();
      expect(await store.find('workspace', snapshotId)).toBeUndefined();
      expect(await jobs.snapshot('workspace', origin.revision)).toBeUndefined();
      expect(
        await PostgresQuery.rows(db, sql`SELECT snapshot_id FROM sir_snapshot_verification`),
      ).toEqual([]);
      expect(await PostgresQuery.rows(db, sql`SELECT span_id FROM sir_retained_excerpt`)).toEqual(
        [],
      );
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Admitted);
      await db.execute(sql`DROP TRIGGER fail_job_completion ON sir_worker_job`);
      const retry = () =>
        jobs.publish(
          replacement,
          admitted,
          declarations,
          expiry + 2,
          after.extraction,
          after.evidence,
          retained,
        );
      const deadline = async () =>
        (
          await PostgresQuery.first<{ until: number }>(
            db,
            sql`SELECT lease_expires_at::float8 AS until FROM sir_worker_job`,
          )
        )?.until;
      const originalDeadline = await deadline();
      if (!originalDeadline) throw Error('Missing replacement deadline');
      // Each progress check and the final completion must reject expired jobs.
      // The renewal, proof and head all belong to the same transaction.
      await db.execute(sql`CREATE FUNCTION expire_job() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN UPDATE sir_worker_job SET lease_expires_at = 0; RETURN NULL; END; $$`);
      for (const [table, failure] of [
        ['sir_assertion', /lease.*before verification/i],
        ['sir_retained_excerpt', /lease.*before verification/i],
        ['sir_snapshot_verification', /lease.*during publication/i],
      ] as const) {
        const relation = sql.identifier(table);
        await db.execute(sql`CREATE TRIGGER expire_job AFTER INSERT ON ${relation}
          FOR EACH STATEMENT EXECUTE FUNCTION expire_job()`);
        await expect(retry()).rejects.toThrow(failure);
        expect(await deadline()).toBe(originalDeadline);
        expect(await store.active('workspace')).toBeUndefined();
        expect(
          await PostgresQuery.rows(db, sql`SELECT snapshot_id FROM sir_snapshot_verification`),
        ).toEqual([]);
        await db.execute(sql`DROP TRIGGER expire_job ON ${relation}`);
      }
      await db.execute(
        sql`CREATE TABLE observed_checkpoint (id serial, stage text, deadline bigint)`,
      );
      await db.execute(sql`CREATE FUNCTION observe_checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN INSERT INTO observed_checkpoint (stage, deadline) SELECT TG_TABLE_NAME, lease_expires_at FROM sir_worker_job; RETURN NEW; END; $$`);
      await db.execute(sql`CREATE TRIGGER observe_renewal AFTER UPDATE OF lease_expires_at ON sir_worker_job
        FOR EACH ROW WHEN (NEW.state = 'queued') EXECUTE FUNCTION observe_checkpoint()`);
      await db.execute(sql`CREATE TRIGGER observe_indexes BEFORE INSERT ON sir_index_state
        FOR EACH ROW EXECUTE FUNCTION observe_checkpoint()`);
      await db.execute(sql`CREATE TRIGGER observe_seal BEFORE UPDATE OF state ON sir_snapshot
        FOR EACH ROW WHEN (NEW.state = 'sealed') EXECUTE FUNCTION observe_checkpoint()`);
      const preparations = vi.spyOn(PostgresQuery, 'insertRows');
      await retry();
      const assertionInserts = preparations.mock.calls.filter(([, statement]) =>
        /INSERT INTO sir_assertion\s*\(/u.test(new PgDialect().sqlToQuery(statement).sql),
      );
      preparations.mockRestore();
      const checkpoints = await PostgresQuery.rows<{ stage: string; until: number }>(
        db,
        sql`SELECT stage, deadline::float8 AS until FROM observed_checkpoint ORDER BY id`,
      );
      expect(checkpoints.map((row) => row.stage)).toEqual([
        'sir_worker_job',
        'sir_index_state',
        'sir_worker_job',
        'sir_snapshot',
      ]);
      let previousDeadline = originalDeadline;
      for (const checkpoint of checkpoints) {
        expect(checkpoint.until).toBeGreaterThan(originalDeadline);
        expect(checkpoint.until).toBeGreaterThanOrEqual(previousDeadline);
        previousDeadline = checkpoint.until;
      }
      expect(assertionInserts).toHaveLength(1);
      expect(after.extraction.status().phase).toBe(ExtractionPhase.Published);
      expect((await store.active('workspace'))?.snapshotId).toBe(snapshotId);
      expect(await jobs.snapshot('workspace', origin.revision)).toBe(snapshotId);
      expect(
        await PostgresQuery.rows(db, sql`SELECT span_id FROM sir_retained_excerpt`),
      ).toHaveLength(retained.entries().length);
      expect(
        await PostgresQuery.rows(
          db,
          sql`
          SELECT workspace_id, snapshot_id, payload_version::text AS payload_version, verifier_version
          FROM sir_snapshot_verification`,
        ),
      ).toEqual([
        {
          workspace_id: 'workspace',
          snapshot_id: snapshotId,
          payload_version: '0',
          verifier_version: 2,
        },
      ]);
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
      // Simulate an existing verified PostgreSQL seal from before this migration.
      await db.execute(sql`DELETE FROM sir_snapshot_verification`);
      await store.publish(initial, old);
      expect(
        await PostgresQuery.rows(db, sql`SELECT snapshot_id FROM sir_snapshot_verification`),
      ).toEqual([{ snapshot_id: old.serialize().snapshotId }]);
      const next = await store.request('workspace-1', second);
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      await expect(store.publish(initial, old)).rejects.toThrow(StaleSnapshotPublication);
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      // Losing a compact support marker must fail complete readback before publishing
      // any proof, job completion or head for the replacement snapshot.
      await db.execute(sql`CREATE FUNCTION lose_local_fact() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.local_fact_run_v1 := NULL; RETURN NEW; END; $$`);
      await db.execute(sql`CREATE TRIGGER lose_fact BEFORE INSERT ON sir_record
        FOR EACH ROW EXECUTE FUNCTION lose_local_fact()`);
      await expect(store.publish(next, latest)).rejects.toThrow(/digest does not match/i);
      expect((await store.active('workspace-1'))?.snapshotId).toBe(old.serialize().snapshotId);
      expect(await store.find('workspace-1', latest.serialize().snapshotId)).toBeUndefined();
      expect(
        await PostgresQuery.rows(db, sql`SELECT snapshot_id FROM sir_snapshot_verification`),
      ).toEqual([{ snapshot_id: old.serialize().snapshotId }]);
      await db.execute(sql`DROP TRIGGER lose_fact ON sir_record`);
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
