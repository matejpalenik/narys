import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  Record_SourceRevision,
  Snapshot,
} from '../../../../docs/sir/executable/generated/model';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '../../src/feature/semantic-model/domain/canonical-identity';
import { SirDraft } from '../../src/feature/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '../../src/feature/semantic-model/domain/sir-rdf-statements';
import { SirSnapshot } from '../../src/feature/semantic-model/domain/sir-snapshot';
import { StaleSnapshotPublication } from '../../src/feature/semantic-model/domain/workspace-model-head';
import { SqliteSirJobs } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const root = new URL('../../../../docs/sir/', import.meta.url);
const schema = new SirSnapshotSchema();
const golden = schema.decode(
  readFileSync(new URL('executable/generated/bank-account.sir.json', root), 'utf8'),
);

class PublicationCandidate {
  static async forOrigin(origin: SourceOrigin): Promise<SirSnapshot> {
    const identity = CanonicalIdentity.revisionKey(origin);
    const revision: Record_SourceRevision = {
      id: CanonicalIdentity.recordId<'SourceRevision'>(origin, identity),
      kind: 'SourceRevision',
      identity,
      repositoryIdentifier: origin.repository,
      revisionIdentifier: origin.revision,
      evidenceIds: [],
    };
    const run = golden.provenance.runs[0];
    if (run === undefined) throw new Error('Missing fixture run shape');
    const initial: Snapshot = {
      ...golden,
      sourceRevisionId: revision.id,
      records: [revision],
      associations: [],
      contexts: [],
      coverage: [
        { subjectId: revision.id, analysis: 'structure', status: 'not-assessed', gapIds: [] },
      ],
      provenance: {
        runs: [{ ...run, producer: 'trusted-workspace-test' }],
        facts: [],
        associations: [],
      },
    };
    const { snapshotId: fixtureId, ...body } = initial;
    const facts = SirRdfStatements.assertedBy(initial).map((fact) => ({
      subjectId: revision.id,
      predicateIri: fact.predicate,
      object: fact.object,
      supports: [{ runId: run.id, basis: 'deterministic' as const, evidenceIds: [] }],
    }));
    const payload = { ...body, provenance: { ...body.provenance, facts } };
    const snapshotId = CanonicalIdentity.snapshotId(payload);
    if (snapshotId === fixtureId)
      throw new Error('Production test candidate must have its own digest');
    const draft = SirDraft.reconstruct(schema.decode(JSON.stringify({ ...payload, snapshotId })));
    const source = { primary: origin, dependencies: [], source: { read: () => undefined } };
    return SirSnapshot.admit(
      draft,
      source,
      { verify: () => Promise.resolve() },
      { verify: () => Promise.resolve() },
    );
  }
}

describe('SQLite canonical snapshot publication', () => {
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
        );
      } finally {
        database.close();
      }

      const script = fileURLToPath(new URL('../../scripts/export-sir.ts', import.meta.url));
      const exportRevision = (revision: string, destination: string) =>
        spawnSync(
          process.execPath,
          ['--import', 'tsx', script, '--revision', revision, '--output', destination],
          {
            cwd: fileURLToPath(new URL('../../', import.meta.url)),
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
        '../../src/feature/architecture/infrastructure/migrations/sqlite/',
        import.meta.url,
      );
      for (const migration of ['0000_workspace.sql', '0001_canonical_semantic_model.sql'])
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
      expect(() => jobs.publish(expired, admitted, declarations, expiry)).toThrow(/lease/i);
      const replacement = jobs.claim('workspace', expiry);
      if (replacement === undefined) throw new Error('Missing replacement lease');
      expect(() => jobs.publish(expired, admitted, declarations, expiry + 1)).toThrow(/lease/i);
      expect(store.active('workspace')).toBeUndefined();
      expect(store.find('workspace', snapshotId)).toBeUndefined();
      sqlite.exec(`CREATE TEMP TRIGGER fail_job_completion BEFORE UPDATE OF state ON sir_worker_job
        WHEN NEW.state = 'complete' BEGIN SELECT RAISE(ABORT, 'forced completion failure'); END`);
      const cause: unknown = expect.objectContaining({ message: 'forced completion failure' });
      expect(() => jobs.publish(replacement, admitted, declarations, expiry + 1)).toThrow(
        expect.objectContaining({ cause }),
      );
      expect(store.active('workspace')).toBeUndefined();
      expect(store.find('workspace', snapshotId)).toBeUndefined();
      expect(jobs.snapshot('workspace', origin.revision)).toBeUndefined();
      sqlite.exec('DROP TRIGGER fail_job_completion');
      jobs.publish(replacement, admitted, declarations, expiry + 2);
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
      expect(store.active('workspace-1')?.snapshotId).toBe(canonical.snapshotId);
      expect(store.find('workspace-2', canonical.snapshotId)).toBeUndefined();
      expect(store.record('workspace-1', canonical.snapshotId, canonical.sourceRevisionId)).toEqual(
        canonical.records[0],
      );
    } finally {
      sqlite.close();
    }
  });
});
