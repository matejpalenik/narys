import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteAnalysisJobs } from '../../src/feature/architecture/infrastructure/stores/job-store-sqlite';
import { SqliteWorkspacePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import { SqliteWorkspaceRepository } from '../../src/feature/architecture/infrastructure/repositories/workspace-repository-sqlite';
import { SqliteAnalysisReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/analysis-read-adapter-sqlite';
import { architecturePublication } from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { AnalysisWorker } from '../../src/feature/architecture/application/analysis-worker';
import { WorkspaceCommands } from '../../src/feature/architecture/application/workspace-commands';
import { WorkspaceQueries } from '../../src/feature/architecture/application/workspace-queries';
import {
  createFlaskJsonAreaFixture,
  FLASK_JSON_AREA,
  FLASK_JSON_REVISION,
} from '../fixtures/flask-json-area';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('private starting-map publication', () => {
  it('configures once, publishes without a session, and reopens revision-bound evidence', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-starting-map-'));
    directories.push(directory);
    const databasePath = join(directory, 'narys.sqlite');
    SqliteMigrations.apply(databasePath);
    const database = SqliteDatabase.open(databasePath);

    try {
      const access = new FixtureWorkspaceAccess();
      const fixture = createFlaskJsonAreaFixture();
      const workspaces = new SqliteWorkspaceRepository(database.db);
      const writer = new SqliteWorkspacePublicationWriter(database.db);
      const jobs = new SqliteAnalysisJobs(database.db);
      const commands = new WorkspaceCommands({
        access,
        workspaces,
        publicationWriter: writer,
        repository: fixture.repository,
      });
      const worker = new AnalysisWorker({
        workspaces,
        analysisReads: new SqliteAnalysisReadAdapter(database.db),
        publicationWriter: writer,
        jobs,
        repository: fixture.repository,
        model: fixture.model,
        sourceChecks: fixture.sourceChecks,
      });
      const queries = new WorkspaceQueries({
        access,
        workspaces,
        readPort: new SqliteWorkspaceReadAdapter(database.db),
      });

      await expect(
        commands.configure({
          sessionId: 'viewer-session',
          workspaceId: 'narys-private',
          repositoryId: 'pallets/flask',
          path: FLASK_JSON_AREA,
          signal: new AbortController().signal,
        }),
      ).resolves.toEqual({ kind: 'denied' });
      await expect(
        queries.read({ sessionId: null, workspaceId: 'narys-private', query: { kind: 'summary' } }),
      ).resolves.toEqual({ kind: 'denied' });

      await expect(
        commands.configure({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          repositoryId: 'pallets/flask',
          path: FLASK_JSON_AREA,
          signal: new AbortController().signal,
        }),
      ).resolves.toEqual({ kind: 'queued' });
      await expect(
        commands.configure({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          repositoryId: 'pallets/flask',
          path: FLASK_JSON_AREA,
          signal: new AbortController().signal,
        }),
      ).resolves.toEqual({ kind: 'already-configured' });
      await expect(
        queries.read({
          sessionId: 'viewer-session',
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).resolves.toMatchObject({ kind: 'workspace', map: { status: 'building' } });

      await expect(
        worker.runDueWork({ now: Date.now(), signal: new AbortController().signal }),
      ).resolves.toEqual({
        kind: 'processed',
      });
      await expect(
        queries.read({
          sessionId: 'viewer-session',
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).resolves.toMatchObject({
        kind: 'workspace',
        map: {
          status: 'published',
          path: FLASK_JSON_AREA,
          commit: FLASK_JSON_REVISION,
          observations: [
            { id: 'flask-jsonify-response', status: 'supported' },
            { id: 'flask-default-provider', status: 'unconfirmed' },
          ],
          scopes: [{ id: 'root', parentId: null, label: FLASK_JSON_AREA }],
          elements: [
            {
              id: 'function-jsonify',
              scopeId: 'root',
              name: 'jsonify()',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
              id: 'symbol-current-app-response-class',
              scopeId: 'root',
              name: 'current_app.response_class',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
              id: 'symbol-dumps',
              scopeId: 'root',
              name: 'dumps',
              evidenceClaimId: 'flask-jsonify-response',
            },
          ],
          relationships: [
            {
              id: 'call-function-jsonify-symbol-current-app-response-class',
              sourceElementId: 'function-jsonify',
              targetElementId: 'symbol-current-app-response-class',
              kind: 'calls',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
              id: 'call-function-jsonify-symbol-dumps',
              sourceElementId: 'function-jsonify',
              targetElementId: 'symbol-dumps',
              kind: 'calls',
              evidenceClaimId: 'flask-jsonify-response',
            },
          ],
        },
      });

      await expect(
        queries.read({
          sessionId: 'viewer-session',
          workspaceId: 'narys-private',
          query: {
            kind: 'observation',
            context: { kind: 'map', commit: FLASK_JSON_REVISION },
            scopeId: 'root',
            target: { kind: 'change', id: 'flask-jsonify-response' },
          },
        }),
      ).resolves.toMatchObject({
        kind: 'workspace',
        observation: {
          status: 'supported',
          evidence: {
            workspaceId: 'narys-private',
            scopeId: 'root',
            claimId: 'flask-jsonify-response',
            revision: FLASK_JSON_REVISION,
            path: 'src/flask/json/__init__.py',
            excerpt:
              '    return current_app.response_class(\n        f"{dumps(data, indent=indent, separators=separators)}\\n",\n        mimetype=current_app.config["JSONIFY_MIMETYPE"],\n    )',
            url: `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/src/flask/json/__init__.py#L300-L303`,
          },
        },
      });

      access.revoke('viewer-session');
      await expect(
        queries.read({
          sessionId: 'viewer-session',
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).resolves.toEqual({ kind: 'denied' });
      await expect(
        queries.read({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          query: {
            kind: 'observation',
            context: { kind: 'map', commit: 'a'.repeat(40) },
            scopeId: 'root',
            target: { kind: 'change', id: 'flask-jsonify-response' },
          },
        }),
      ).resolves.toMatchObject({ kind: 'workspace', observation: { kind: 'unavailable' } });
    } finally {
      database.close();
    }
  });

  it('keeps a failed analysis queued and publishes one complete result after retry', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-starting-map-retry-'));
    directories.push(directory);
    const databasePath = join(directory, 'narys.sqlite');
    SqliteMigrations.apply(databasePath);
    const database = SqliteDatabase.open(databasePath);

    try {
      const access = new FixtureWorkspaceAccess();
      const fixture = createFlaskJsonAreaFixture({ failFirstModelCall: true });
      const workspaces = new SqliteWorkspaceRepository(database.db);
      const writer = new SqliteWorkspacePublicationWriter(database.db);
      const jobs = new SqliteAnalysisJobs(database.db);
      const commands = new WorkspaceCommands({
        access,
        workspaces,
        publicationWriter: writer,
        repository: fixture.repository,
      });
      const worker = new AnalysisWorker({
        workspaces,
        analysisReads: new SqliteAnalysisReadAdapter(database.db),
        publicationWriter: writer,
        jobs,
        repository: fixture.repository,
        model: fixture.model,
        sourceChecks: fixture.sourceChecks,
      });

      await commands.configure({
        sessionId: 'maintainer-session',
        workspaceId: 'narys-private',
        repositoryId: 'pallets/flask',
        path: FLASK_JSON_AREA,
        signal: new AbortController().signal,
      });
      await expect(
        worker.runDueWork({ now: Date.now(), signal: new AbortController().signal }),
      ).resolves.toEqual({
        kind: 'processed',
      });
      expect(
        new SqliteWorkspaceReadAdapter(database.db).read({
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).toMatchObject({ map: { status: 'building' } });
      await expect(
        worker.runDueWork({ now: Date.now() + 60_000, signal: new AbortController().signal }),
      ).resolves.toEqual({
        kind: 'processed',
      });
      await expect(
        worker.runDueWork({ now: Date.now() + 120_000, signal: new AbortController().signal }),
      ).resolves.toEqual({
        kind: 'idle',
      });
      const publicationCount = database.db
        .select({ value: count() })
        .from(architecturePublication)
        .where(eq(architecturePublication.workspaceId, 'narys-private'))
        .get();
      expect(publicationCount?.value).toBe(1);
    } finally {
      database.close();
    }
  });
});

class FixtureWorkspaceAccess {
  #revoked = new Set<string>();

  authorize(input: {
    readonly sessionId: string | null;
    readonly workspaceId: string;
    readonly permission: 'read' | 'configure';
    readonly repositoryId?: string;
    readonly signal: AbortSignal;
  }) {
    if (input.sessionId === null || this.#revoked.has(input.sessionId)) {
      return Promise.resolve({ kind: 'denied' as const, reason: 'session' as const });
    }
    if (input.permission === 'configure' && input.sessionId !== 'maintainer-session') {
      return Promise.resolve({ kind: 'denied' as const, reason: 'role' as const });
    }
    return Promise.resolve({
      kind: 'allow' as const,
      grant: {
        workspaceId: input.workspaceId,
        repositoryId: input.repositoryId ?? 'pallets/flask',
        sessionId: input.sessionId,
        userId: input.sessionId,
        bootstrapMaintainer: input.sessionId === 'maintainer-session',
        role:
          input.sessionId === 'maintainer-session' ? ('maintainer' as const) : ('viewer' as const),
        sessionExpiresAt: Date.now() + 60_000,
        repositoryVerifiedAt: Date.now(),
      },
    });
  }

  revoke(sessionId: string): void {
    this.#revoked.add(sessionId);
  }
}
