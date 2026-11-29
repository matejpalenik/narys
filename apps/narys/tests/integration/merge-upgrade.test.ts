import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { mergeScan } from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { CandidateStartingMapSchema } from '../../src/feature/architecture/application/candidate-contract';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import migrationJournal from '../../src/feature/architecture/infrastructure/migrations/sqlite/meta/_journal.json';
import { createFlaskJsonAreaFixture, FLASK_JSON_AREA } from '../fixtures/flask-json-area';

const startingMapTags = ['0000_auth_starter', '0001_whole_brood', '0002_furry_the_fallen'];
const workspaceId = 'legacy-workspace';
const userId = 'legacy-user';
const sessionId = 'legacy-session';

/** Copies the exact migration history used by an older release. */
function prepareMigrations(directory: string, tags: readonly string[]): string {
  const folder = join(directory, 'previous-migrations');
  mkdirSync(join(folder, 'meta'), { recursive: true });
  const entries = migrationJournal.entries.slice(0, tags.length);
  expect(entries.map(({ tag }) => tag)).toEqual(tags);
  for (const tag of tags) {
    const file = fileURLToPath(
      new URL(
        '../../src/feature/architecture/infrastructure/migrations/sqlite/' + tag + '.sql',
        import.meta.url,
      ),
    );
    copyFileSync(file, join(folder, tag + '.sql'));
  }
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({ ...migrationJournal, entries }),
  );
  return folder;
}

it('upgrades an existing protected starting map and preserves its pinned evidence and session', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-merge-upgrade-'));
  const path = join(directory, 'narys.sqlite');
  const before = new Database(path);
  const now = Date.now();
  const expires = now + 60_000;
  const fixture = createFlaskJsonAreaFixture();
  const signal = new AbortController().signal;

  try {
    const source = await fixture.repository.resolveArea({
      repositoryId: 'pallets/flask',
      path: FLASK_JSON_AREA,
      signal,
    });
    const { observations } = CandidateStartingMapSchema.parse(
      await fixture.model.propose({
        path: FLASK_JSON_AREA,
        revision: source.revision,
        files: source.files,
        signal,
      }),
    );
    const results = await Promise.all(
      observations.map((candidate) =>
        fixture.sourceChecks.check({
          workspaceId,
          candidate,
          repository: source.repository,
          revision: source.revision,
          selectedPath: FLASK_JSON_AREA,
          files: source.files,
        }),
      ),
    );
    const supported = results.find(({ observation }) => observation.status === 'supported');
    if (!supported?.observation.evidence)
      throw new Error('Expected the source-backed Flask fixture.');
    const map = JSON.stringify({
      workspaceId,
      repositoryId: source.repository.id,
      path: FLASK_JSON_AREA,
      commit: source.revision,
      scopes: [{ id: 'root', parentId: null, label: FLASK_JSON_AREA }],
      elements: results.flatMap(({ elements }) => elements),
      relationships: results.flatMap(({ relationships }) => relationships),
      observations: results.map(({ observation }) => observation),
    });

    migrate(drizzle(before), { migrationsFolder: prepareMigrations(directory, startingMapTags) });
    before.transaction(() => {
      before
        .prepare('INSERT INTO user (id, name, email) VALUES (?, ?, ?)')
        .run(userId, 'Fixture viewer', 'viewer@example.test');
      before
        .prepare(
          'INSERT INTO session (id, user_id, token, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(sessionId, userId, 'fixture-only-session-token', expires, now);
      before
        .prepare(
          `
        INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           initial_revision, current_revision, configured_by, version, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?)
      `,
        )
        .run(
          workspaceId,
          source.repository.id,
          source.repository.owner,
          source.repository.name,
          source.repository.url,
          FLASK_JSON_AREA,
          source.revision,
          source.revision,
          userId,
          now,
        );
      before
        .prepare(
          'INSERT INTO workspace_grant (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run('legacy-grant', workspaceId, userId, 'viewer', now);
      before
        .prepare(
          `
        INSERT INTO architecture_publication (id, workspace_id, revision, payload, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
        )
        .run('legacy-publication', workspaceId, source.revision, map, now);
      before
        .prepare(
          `
        INSERT INTO analysis_job
          (id, workspace_id, repository_id, path, revision, status, attempts, next_attempt_at, created_at)
        VALUES (?, ?, ?, ?, ?, 'complete', 1, ?, ?)
      `,
        )
        .run(
          'legacy-job',
          workspaceId,
          source.repository.id,
          FLASK_JSON_AREA,
          source.revision,
          now,
          now,
        );
    })();
    before.close();

    expect(() => SqliteDatabase.open(path).close()).toThrow('migration history is incompatible');
    SqliteMigrations.apply(path);
    SqliteMigrations.apply(path);
    const upgraded = SqliteDatabase.open(path);
    try {
      const projection = new SqliteWorkspaceReadAdapter(upgraded.db).read({
        access: {
          workspaceId,
          repositoryId: source.repository.id,
          sessionId,
          userId,
          role: 'viewer',
          bootstrapMaintainer: false,
          sessionExpiresAt: expires,
          repositoryVerifiedAt: now,
        },
        query: {
          kind: 'observation',
          context: { kind: 'map', commit: source.revision },
          scopeId: 'root',
          target: { kind: 'change', id: supported.observation.id },
        },
      });
      expect(projection).toMatchObject({
        map: { status: 'published', commit: source.revision },
        observation: { evidence: supported.observation.evidence },
      });
    } finally {
      upgraded.close();
    }

    const stored = new Database(path, { readonly: true });
    try {
      expect(stored.prepare('SELECT payload FROM architecture_publication').all()).toEqual([
        { payload: map },
      ]);
      expect(stored.prepare('SELECT id, status FROM analysis_job').all()).toEqual([
        { id: 'legacy-job', status: 'complete' },
      ]);
    } finally {
      stored.close();
    }
  } finally {
    if (before.open) before.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('adds the retry position without resetting a saved branch scan', () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-attribution-upgrade-'));
  const path = join(directory, 'narys.sqlite');
  const before = new Database(path);
  const revision = 'a'.repeat(40);

  try {
    migrate(drizzle(before), {
      migrationsFolder: prepareMigrations(directory, [
        ...startingMapTags,
        '0003_architecture-merge-review',
      ]),
    });
    before
      .prepare(
        `
        INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           initial_revision, current_revision, configured_by, created_at)
        VALUES (?, 'fixture/narys', 'fixture', 'narys', 'https://github.com/fixture/narys', 'src', ?, ?, ?, 1)
      `,
      )
      .run(workspaceId, revision, revision, userId);
    before
      .prepare(
        `
        INSERT INTO merge_scan (workspace_id, frontier, watermark, next_scan_at)
        VALUES (?, ?, 8, 120000)
      `,
      )
      .run(workspaceId, revision);
    before.close();

    SqliteMigrations.apply(path);
    const upgraded = SqliteDatabase.open(path);
    try {
      expect(upgraded.db.select().from(mergeScan).get()).toMatchObject({
        workspaceId,
        frontier: revision,
        watermark: 8,
        nextScanAt: 120_000,
        attributionCursor: null,
      });
    } finally {
      upgraded.close();
    }
  } finally {
    if (before.open) before.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
