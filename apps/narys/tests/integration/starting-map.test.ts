import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteAnalysisJobs } from '../../src/feature/architecture/infrastructure/stores/job-store-sqlite';
import { SqliteWorkspacePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import { SqliteWorkspaceRepository } from '../../src/feature/architecture/infrastructure/repositories/workspace-repository-sqlite';
import { SqliteAnalysisReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/analysis-read-adapter-sqlite';
import {
  session,
  user,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import type { NarysDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architecturePublication,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { TanStackAiAdapter } from '../../src/feature/architecture/infrastructure/inference/tanstack-ai-adapter';
import { CandidateStartingMapSchema } from '../../src/feature/architecture/application/candidate-contract';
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
  vi.unstubAllEnvs();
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
      access.persistSession(database.db, 'maintainer-session');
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

      const expiresDuringSetup = new WorkspaceCommands({
        access,
        workspaces,
        publicationWriter: writer,
        repository: {
          ...fixture.repository,
          async resolveArea(input) {
            const result = await fixture.repository.resolveArea(input);
            database.db.delete(session).where(eq(session.id, 'maintainer-session')).run();
            return result;
          },
        },
      });
      await expect(
        expiresDuringSetup.configure({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          repositoryId: 'pallets/flask',
          path: FLASK_JSON_AREA,
          signal: new AbortController().signal,
        }),
      ).resolves.toEqual({ kind: 'denied' });
      expect(workspaces.load('narys-private')).toBeUndefined();
      access.persistSession(database.db, 'maintainer-session');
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
      access.persistSession(database.db, 'viewer-session');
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
              scopeId: 'root',
              name: 'jsonify()',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
              scopeId: 'root',
              name: 'current_app.response_class',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
              scopeId: 'root',
              name: 'dumps',
              evidenceClaimId: 'flask-jsonify-response',
            },
          ],
          relationships: [
            {
              kind: 'calls',
              evidenceClaimId: 'flask-jsonify-response',
            },
            {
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

  it('retries only the configured local provider and publishes one map with shared nodes', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-starting-map-retry-'));
    directories.push(directory);
    const databasePath = join(directory, 'narys.sqlite');
    SqliteMigrations.apply(databasePath);
    const database = SqliteDatabase.open(databasePath);

    try {
      const access = new FixtureWorkspaceAccess();
      access.persistSession(database.db, 'maintainer-session');
      const fixture = createFlaskJsonAreaFixture();
      const proposal = CandidateStartingMapSchema.parse(
        await fixture.model.propose({
          path: FLASK_JSON_AREA,
          revision: FLASK_JSON_REVISION,
          files: [],
          signal: new AbortController().signal,
        }),
      );
      const supports = proposal.observations.flatMap((candidate) => {
        const source = candidate.source;
        if (source === null) return [candidate];
        return source.expectedCalls.map((call, index) => ({
          ...candidate,
          id: candidate.id + '-' + index,
          source: { ...source, expectedCalls: [call] },
        }));
      });
      const destinations: string[] = [];
      const transport: typeof fetch = (input, init) => {
        const request = new Request(input, init);
        destinations.push(request.url);
        if (destinations.length === 1) return Promise.reject(new Error('Fixture Ollama offline.'));
        return Promise.resolve(
          new Response(
            JSON.stringify({
              model: 'narys-test-model',
              message: { role: 'assistant', content: JSON.stringify({ observations: supports }) },
              done: true,
            }) + '\n',
          ),
        );
      };
      vi.stubEnv('OPENAI_API_KEY', 'test-only-openai');
      vi.stubEnv('ANTHROPIC_API_KEY', 'test-only-anthropic');
      const model = new TanStackAiAdapter(
        {
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
          model: 'narys-test-model',
          maxOutputTokens: 8000,
        },
        transport,
      );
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
        model,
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
      const queries = new WorkspaceQueries({
        access,
        readPort: new SqliteWorkspaceReadAdapter(database.db),
      });
      await expect(
        queries.read({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).resolves.toMatchObject({ map: { status: 'building' } });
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
      await expect(
        queries.read({
          sessionId: 'maintainer-session',
          workspaceId: 'narys-private',
          query: { kind: 'summary' },
        }),
      ).resolves.toMatchObject({
        map: {
          status: 'published',
          relationships: [
            expect.objectContaining({ evidenceClaimId: 'flask-jsonify-response-0' }),
            expect.objectContaining({ evidenceClaimId: 'flask-jsonify-response-1' }),
          ],
        },
      });
      const current = workspaces.load('narys-private')?.aggregate.currentMap;
      expect(current?.elements.filter((element) => element.name === 'jsonify()')).toHaveLength(1);
      expect(destinations).toEqual([
        'http://127.0.0.1:11434/api/chat',
        'http://127.0.0.1:11434/api/chat',
      ]);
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
  it.each([false, true])(
    'publishes an explicit evidence gap when the model has no supported relationships (empty proposal %s)',
    async (emptyProposal) => {
      const directory = mkdtempSync(join(tmpdir(), 'narys-unconfirmed-map-'));
      directories.push(directory);
      const path = join(directory, 'narys.sqlite');
      SqliteMigrations.apply(path);
      const database = SqliteDatabase.open(path);
      try {
        const access = new FixtureWorkspaceAccess();
        const sessionId = 'maintainer-session';
        const workspaceId = 'narys-private';
        const signal = new AbortController().signal;
        access.persistSession(database.db, sessionId);
        const fixture = createFlaskJsonAreaFixture();
        const workspaces = new SqliteWorkspaceRepository(database.db);
        const publicationWriter = new SqliteWorkspacePublicationWriter(database.db);
        const commands = new WorkspaceCommands({
          access,
          workspaces,
          publicationWriter,
          repository: fixture.repository,
        });
        await expect(
          commands.configure({
            sessionId,
            workspaceId,
            repositoryId: 'pallets/flask',
            path: FLASK_JSON_AREA,
            signal,
          }),
        ).resolves.toEqual({ kind: 'queued' });
        const worker = new AnalysisWorker({
          workspaces,
          analysisReads: new SqliteAnalysisReadAdapter(database.db),
          publicationWriter,
          jobs: new SqliteAnalysisJobs(database.db),
          repository: fixture.repository,
          sourceChecks: fixture.sourceChecks,
          model: {
            async propose(input) {
              const proposal = CandidateStartingMapSchema.parse(await fixture.model.propose(input));
              return {
                observations: emptyProposal
                  ? []
                  : proposal.observations.filter((candidate) => candidate.source === null),
              };
            },
          },
        });
        await worker.runDueWork({ now: Date.now(), workspaceId, signal });
        expect(workspaces.load(workspaceId)?.aggregate.currentMap).toMatchObject({
          commit: FLASK_JSON_REVISION,
          observations: [
            {
              id: emptyProposal ? 'starting-map-coverage' : 'flask-default-provider',
              status: 'unconfirmed',
            },
          ],
          elements: [],
          relationships: [],
        });
      } finally {
        database.close();
      }
    },
  );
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

  persistSession(database: NarysDatabase, id: string): void {
    const now = Date.now();
    database
      .insert(user)
      .values({ id, name: id, email: id + '@example.test' })
      .onConflictDoNothing()
      .run();
    database
      .insert(session)
      .values({
        id,
        userId: id,
        token: id,
        expiresAt: new Date(now + 60_000),
        updatedAt: new Date(now),
      })
      .run();
    if (id === 'viewer-session') {
      database
        .insert(workspaceGrant)
        .values({
          workspaceId: 'narys-private',
          userId: id,
          role: 'viewer',
          createdAt: now,
        })
        .run();
    }
  }

  revoke(sessionId: string): void {
    this.#revoked.add(sessionId);
  }
}
