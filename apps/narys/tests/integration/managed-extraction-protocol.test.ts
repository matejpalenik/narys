import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  RepositoryExtraction,
  type IndexedRevision,
  type PinnedSourceCodeRepositorySource,
} from '../../src/feature/architecture/application/repository-analysis';
import type {
  ExtractionProtocol,
  ManagedExtractionPort,
  ManagedTurn,
} from '../../src/feature/architecture/application/extraction-ports';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';
import {
  canonicalExtractionJson,
  ExtractionBundle,
  type ExtractionRequest,
  extractionDigest,
} from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { ExtractionVerifier } from '../../src/feature/architecture/infrastructure/analysis/extraction-verifier';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { ScipRepositoryIndex } from '../../src/feature/architecture/infrastructure/analysis/scip-repository-index';
import {
  projectIndexScopeId,
  type TrackedRepositoryEntry,
} from '../../src/feature/architecture/domain/repository-analysis';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryMapPublication,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { firstMapFixture } from '../fixtures/first-map';
import { sql } from 'drizzle-orm';

const vocab = {
  source: 'urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4',
  binding: 'urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c',
  callable: 'urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16',
  written: 'urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53',
  writtenText: 'urn:uuid:7d4680cb-9138-4e29-bd37-2a2870846e7a',
  bindingLevel: 'urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4',
  hasCallable: 'urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000',
  hasWritten: 'urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080',
} as const;

it('drains all 66 eligible projects with a running limit of 64 across SQLite restarts', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-66-projects-'));
  const path = join(temp, 'workspace.sqlite');
  SqliteMigrations.apply(path);
  let database = SqliteDatabase.open(path);
  const artifacts = new LocalExtractionArtifacts(temp);
  const now = Date.now();
  const signal = new AbortController().signal;
  const commit = 'a'.repeat(40);
  const run = {
    runId: 'run',
    workspaceId: 'workspace',
    source: {
      branch: 'main',
      commit,
      sourceCodeRepository: {
        id: 'example/projects',
        owner: 'example',
        name: 'projects',
        url: 'https://github.com/example/projects',
      },
    },
  };
  const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
  try {
    const inventory = await write([]);
    const bundle = await ExtractionBundle.load(
      fileURLToPath(new URL('../../../..', import.meta.url)),
      {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () => Promise.resolve([]),
          readFile: () => Promise.resolve(undefined),
        },
      },
    );
    const indexDigest = await write('fixture SCIP index');
    const coverage = Array.from({ length: 66 }, (_, offset) => ({
      project: `apps/project-${String(offset + 1).padStart(2, '0')}`,
      status: AnalysisScopeStatus.Checked,
      reason: null,
      index: indexDigest,
    }));
    const index = await write({
      version: 3,
      run,
      inventory,
      policy: { kind: 'configured', configurationBlob: null, ignoreBlob: null },
      scopes: coverage.map((entry) => ({
        ...entry,
        id: projectIndexScopeId(entry),
        config: `${entry.project}/tsconfig.json`,
        sourcePaths: [`${entry.project}/main.ts`],
        imports: [],
      })),
    });
    database.db
      .insert(architectureWorkspace)
      .values({
        id: run.workspaceId,
        repositoryId: run.source.sourceCodeRepository.id,
        repositoryOwner: 'example',
        repositoryName: 'projects',
        repositoryUrl: run.source.sourceCodeRepository.url,
        selectedPath: '.',
        initialRevision: commit,
        trackedBranch: 'main',
        configuredBy: 'fixture',
        createdAt: now,
      })
      .run();
    database.db
      .insert(repositoryAnalysisRun)
      .values({
        id: run.runId,
        workspaceId: run.workspaceId,
        commit,
        status: AnalysisScopeStatus.Checked,
        phase: AnalysisPhase.Index,
        nextAttemptAt: now,
        inventoryDigest: inventory,
        indexDigest: index,
        coverage,
      })
      .run();
    const admitted = await write('checked');
    const accepted = new Map<string, ManagedTurn>();
    let stagingInterrupted = false;
    let acceptedInterrupted = false;
    let recoveredTurn = false;
    let allowCompletion = false;
    let interruptedKey: string | undefined;
    const remote: ManagedExtractionPort = {
      reserve: (attempt) => Promise.resolve(`session-${attempt.attemptId}`),
      start: ({ attempt, sessionId, rememberStaging, staging }) => {
        if (!stagingInterrupted) {
          stagingInterrupted = true;
          interruptedKey = attempt.submissionKey;
          rememberStaging?.({ environmentId: 'fixture', uploadedPaths: ['/workspace/source'] });
          return Promise.reject(new Error('Interrupted after checkpoint'));
        }
        const existing = accepted.get(attempt.submissionKey);
        if (existing) {
          if (attempt.submissionKey === interruptedKey) recoveredTurn = true;
          return Promise.resolve(existing);
        }
        const turn = { sessionId, turnId: `turn-${attempt.attemptId}`, artifactPath: 'fixture' };
        accepted.set(attempt.submissionKey, turn);
        if (attempt.submissionKey === interruptedKey) {
          expect(staging?.uploadedPaths).toEqual(['/workspace/source']);
          acceptedInterrupted = true;
          return Promise.reject(new Error('Response lost after recorder accepted the turn'));
        }
        return Promise.resolve(turn);
      },
      observe: () =>
        Promise.resolve(
          allowCompletion ? { kind: 'completed', artifact: admitted } : { kind: 'waiting' },
        ),
    };
    const protocol: ExtractionProtocol = {
      plan: bundle.plan.bind(bundle),
      prepare: (indexed, scope, selection) => {
        const mode = selection ? ('extract' as const) : ('select' as const);
        const attemptId = `${scope.id}-${mode}`;
        return Promise.resolve({
          run: indexed.run,
          scopeId: scope.id,
          taskId: attemptId,
          attemptId,
          mode,
          request: admitted,
          submissionKey: attemptId,
          selection,
          sourceComplete: true,
        });
      },
      acceptSelection: () => Promise.resolve(true),
      check: () => Promise.resolve({ kind: 'admitted', records: admitted, coverage: admitted }),
      compose: () =>
        Promise.resolve(
          firstMapFixture({
            workspaceId: run.workspaceId,
            repositoryId: run.source.sourceCodeRepository.id,
            commit,
          }).map,
        ),
    };
    const newWorker = () =>
      new RepositoryExtraction({
        store: new SqliteExtractionStore(database.db),
        remote,
        protocol,
        artifacts,
        registry: bundle.registry,
      });
    let worker = newWorker();
    const restart = () => {
      database.close();
      database = SqliteDatabase.open(path);
      worker = newWorker();
    };
    const row = () => database.db.select().from(repositoryExtraction).get();
    database.db
      .run(sql`CREATE TRIGGER interrupt_plan BEFORE UPDATE OF scopes ON repository_extraction
      WHEN OLD.scopes IS NULL AND NEW.scopes IS NOT NULL BEGIN SELECT RAISE(FAIL, 'interrupted plan'); END`);
    await expect(worker.runDueWork({ now, signal })).rejects.toThrow('interrupted plan');
    expect(row()?.scopes).toBeNull();
    expect(accepted.size).toBe(0);
    database.db.run(sql`DROP TRIGGER interrupt_plan`);
    let time = now + 5_000;
    await worker.runDueWork({ now: time, signal });
    expect(row()?.scopes).toHaveLength(66);
    restart();
    let restartedAfterStage = false;
    let restartedAfterTurn = false;
    let reachedCapacity = false;
    for (let tick = 0; tick < 1_200 && row()?.completedAt === null; tick++) {
      time = Math.max(time + 1, row()?.nextAttemptAt ?? time);
      await worker.runDueWork({ now: time, signal });
      const current = row();
      const running = current?.scopes?.filter(
        ({ status }) => status === AnalysisScopeStatus.Running,
      ).length;
      expect(running).toBeLessThanOrEqual(64);
      if (current?.completedAt === null)
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
      if (running === 64 && !reachedCapacity) {
        reachedCapacity = true;
        expect(
          current?.scopes?.filter(({ status }) => status === AnalysisScopeStatus.Queued),
        ).toHaveLength(2);
        restart();
      }
      if (stagingInterrupted && !restartedAfterStage) {
        restart();
        restartedAfterStage = true;
      }
      if (acceptedInterrupted && !restartedAfterTurn) {
        restart();
        restartedAfterTurn = true;
      }
      if (reachedCapacity && restartedAfterTurn && recoveredTurn) allowCompletion = true;
    }
    expect(reachedCapacity && restartedAfterStage && restartedAfterTurn && recoveredTurn).toBe(
      true,
    );
    expect(row()?.completedAt).toEqual(expect.any(Number));
    expect(new Set(row()?.scopes?.map(({ id }) => id)).size).toBe(66);
    expect(row()?.scopes?.every(({ status }) => status === AnalysisScopeStatus.Checked)).toBe(true);
    expect(accepted.size).toBe(132);
    expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
  } finally {
    database.close();
    await rm(temp, { recursive: true, force: true });
  }
});

it.runIf(
  process.platform === 'darwin' &&
    Boolean(process.env.NARYS_TEST_SCIP_NODE && process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY),
)(
  'adopts pinned folders and compiler inputs while keeping hosted assignments and Files independent',
  async () => {
    const temp = await mkdtemp(join(tmpdir(), 'narys-configured-protocol-'));
    const signal = new AbortController().signal;
    const root = fileURLToPath(new URL('../../../..', import.meta.url));
    const commit = 'a'.repeat(40);
    const appHelper = 'apps/narys/internal/pinned.ts';
    const run = {
      workspaceId: 'configured',
      runId: 'configured-run',
      source: {
        commit,
        branch: 'main',
        sourceCodeRepository: {
          id: 'example/configured',
          name: 'configured',
          owner: 'example',
          url: 'https://github.com/example/configured',
        },
      },
    };
    const files = new Map([
      ['narys.toml', 'projects = ["apps/", "apps/website/", "missing", "narys.toml", "python"]'],
      ['.narysignore', '# everything inside the configured folders is eligible'],
      ['tsconfig.base.json', '{"compilerOptions":{"strict":true}}'],
      [
        'apps/narys/tsconfig.json',
        '{"extends":"../../tsconfig.base.json","include":["*.ts"],"references":[{"path":"../../packages/shared"}]}',
      ],
      [
        'apps/narys/main.ts',
        'import { local } from "./internal/pinned"; import { shared } from "../../packages/shared/model"; export const result = local() + shared();',
      ],
      [appHelper, 'export const local = () => "app";'],
      ['apps/narys/internal/unused.ts', 'export const unreachable = true;'],
      ['apps/website/tsconfig.build.json', '{"include":["*.ts"]}'],
      ['apps/website/main.ts', 'export const page = true;'],
      [
        'packages/shared/tsconfig.json',
        '{"compilerOptions":{"composite":true},"include":["*.ts"]}',
      ],
      ['packages/shared/model.ts', 'export function shared(): string { return "pinned"; }'],
      ['tools/standalone/tsconfig.json', '{"include":["*.ts"]}'],
      ['tools/standalone/main.ts', 'export const unrelated = true;'],
      ['python/worker.py', 'print("outside supported languages")'],
    ]);
    const artifacts = new LocalExtractionArtifacts(temp);
    const entries = new Map<string, TrackedRepositoryEntry>();
    for (const [path, content] of files) {
      entries.set(path, { path, mode: '100644', objectId: extractionDigest(content).slice(0, 40) });
      const segments = path.split('/');
      for (let count = 1; count < segments.length; count++) {
        const directory = segments.slice(0, count).join('/');
        entries.set(directory, { path: directory, mode: '040000', objectId: 'b'.repeat(40) });
      }
    }
    const tracked = [...entries.values()];
    const inventory = await artifacts.write(Buffer.from(JSON.stringify(tracked)));
    const advanced = new Map(files).set('narys.toml', 'projects=[]').set('.narysignore', '/apps/');
    const ignoredPin = 'b'.repeat(40);
    const ignoredFiles = new Map(files).set(
      '.narysignore',
      `/apps/website/\n/packages/shared/model.ts\n/${appHelper}\n`,
    );
    const readFile = vi.fn<PinnedSourceCodeRepositorySource['readFile']>(
      ({ run: supplied, path }) => {
        const pinnedFiles =
          supplied.source.commit === commit
            ? files
            : supplied.source.commit === ignoredPin
              ? ignoredFiles
              : advanced;
        const raw = pinnedFiles.get(GitTreePath.toText(path.value) ?? path.value);
        return Promise.resolve(raw === undefined ? undefined : Buffer.from(raw));
      },
    );
    const indexer = new ScipRepositoryIndex({
      artifacts: temp,
      node: process.env.NARYS_TEST_SCIP_NODE,
      toolDirectory: process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY,
      readFile,
    });
    try {
      const result = await indexer.index(run, tracked, signal, inventory);
      expect(result.coverage).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            project: 'missing',
            reason: 'configured-directory-unavailable',
          }),
          expect.objectContaining({
            project: 'narys.toml',
            reason: 'configured-directory-unavailable',
          }),
          expect.objectContaining({ project: 'python', status: AnalysisScopeStatus.Unsupported }),
        ]),
      );
      const local = readFile.mock.calls.map(([{ path }]) => path.value);
      expect(local).toContain('tsconfig.base.json');
      expect(local, local.join(', ')).toContain('packages/shared/model.ts');
      expect(local).toContain('packages/shared/tsconfig.json');
      expect(local).toContain(appHelper);
      expect(local).not.toContain('apps/narys/internal/unused.ts');
      expect(local).not.toContain('tools/standalone/main.ts');
      expect(local).not.toContain('tools/standalone/tsconfig.json');
      expect(result.index).not.toBeNull();
      if (!result.index) throw new Error('Missing configured manifest.');
      const bundle = await ExtractionBundle.load(root, {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () => Promise.resolve(tracked),
          readFile,
        },
      });
      const indexed: IndexedRevision = {
        run,
        inventory,
        index: result.index,
        registry: bundle.registry,
        projectScopeIds: result.coverage.map(projectIndexScopeId),
      };
      const plan = await bundle.plan(indexed, signal);
      const queued = plan.filter(({ status }) => status === AnalysisScopeStatus.Queued);
      expect(queued.map(({ root }) => root)).toEqual(['apps/narys', 'apps/website']);
      const manifest: unknown = JSON.parse(
        new TextDecoder().decode(await artifacts.read(result.index)),
      );
      const { scopes } = z
        .object({
          scopes: z.array(
            z.object({ project: z.string(), imports: z.array(z.unknown()).optional() }),
          ),
        })
        .parse(manifest);
      expect(scopes.find(({ project }) => project === 'apps/narys')?.imports).toContainEqual({
        from: 'apps/narys/main.ts',
        to: 'packages/shared/model.ts',
        specifier: '../../packages/shared/model',
      });
      const foreignManifest = await artifacts.write(
        Buffer.from(
          JSON.stringify({
            ...z.record(z.string(), z.unknown()).parse(manifest),
            run: { ...run, source: { ...run.source, commit: 'c'.repeat(40) } },
          }),
        ),
      );
      const legacyManifest = await artifacts.write(
        Buffer.from(
          JSON.stringify({ ...z.record(z.string(), z.unknown()).parse(manifest), version: 2 }),
        ),
      );
      const legacyIndex = { ...indexed, index: legacyManifest };
      const legacyPlan = await bundle.reconcilePlan(legacyIndex, queued, signal);
      expect(legacyPlan).toEqual([
        expect.objectContaining({
          label: 'narys.toml',
          status: AnalysisScopeStatus.Failed,
          reason: 'policy-reindex-required',
        }),
      ]);
      for (const scope of queued) {
        const attempt = await bundle.prepare(indexed, scope, null, signal);
        const payload = await bundle.stage(attempt, signal);
        expect(
          [...payload.keys()].filter((path) => path.startsWith('/workspace/inputs/source/')),
        ).toEqual(expect.arrayContaining([`/workspace/inputs/source/${scope.root}/main.ts`]));
        expect(payload.has(`/workspace/inputs/source/${appHelper}`)).toBe(
          scope.root === 'apps/narys',
        );
        expect(payload.has('/workspace/inputs/source/apps/narys/internal/unused.ts')).toBe(false);
        expect(
          [...payload.keys()]
            .filter((path) => path.startsWith('/workspace/inputs/source/'))
            .every((path) => path.startsWith(`/workspace/inputs/source/${scope.root}/`)),
        ).toBe(true);
        expect(await bundle.compilerImports(await bundle.request(attempt))).toEqual(
          scope.root === 'apps/narys'
            ? [{ from: 'apps/narys/main.ts', to: appHelper, specifier: './internal/pinned' }]
            : [],
        );
        const foreign = {
          ...attempt,
          assignment: { version: 3 as const, manifest: foreignManifest },
        };
        await expect(bundle.stage(foreign, signal)).rejects.toThrow('checked compiler assignment');
      }
      expect(JSON.parse(new TextDecoder().decode(await artifacts.read(inventory)))).toEqual(
        tracked,
      );
      expect(await bundle.plan(indexed, signal)).toEqual(plan);
      const ignoredTracked = tracked.map((entry) =>
        entry.path === '.narysignore'
          ? {
              ...entry,
              objectId: extractionDigest(ignoredFiles.get(entry.path) ?? '').slice(0, 40),
            }
          : entry,
      );
      const ignoredInventory = await artifacts.write(Buffer.from(JSON.stringify(ignoredTracked)));
      readFile.mockClear();
      const ignored = await indexer.index(
        { ...run, source: { ...run.source, commit: ignoredPin } },
        ignoredTracked,
        signal,
        ignoredInventory,
      );
      expect(ignored.coverage).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ project: 'apps/website', reason: 'excluded-by-narysignore' }),
          expect.objectContaining({ project: 'apps/narys', reason: 'missing-build-context' }),
        ]),
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(
        'packages/shared/model.ts',
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(
        'apps/website/main.ts',
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(appHelper);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
  30_000,
);

it('admits only a concrete cross-project binding of the selected ontology at the accepted revision', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-extraction-protocol-'));
  const signal = new AbortController().signal;
  const root = fileURLToPath(new URL('../../../..', import.meta.url));
  const caller = 'packages/web/src/dispatcher.ts';
  const route = 'packages/web/src/app/route.ts';
  const declaration = 'packages/jobs/src/queue.native.ts';
  const alternative = 'packages/jobs/src/queue.ts';
  const specifier = '../../jobs/src/queue';
  const excluded = 'packages/jobs/src/queue.test.ts';
  const unrelated = 'packages/jobs/src/unrelated.ts';
  const disjoint = 'packages/web/internal/secret-fixture.ts';
  const ignored = 'packages/web/src/generated.ts';
  const routeComment = '// Route context\n';
  const acceptedRouteSpan =
    routeComment.repeat(25) + 'export function GET(){ return new Response(); }';
  const fullRoute = routeComment + acceptedRouteSpan;
  const content = new Map([
    ['.narysignore', `/${ignored}\n`],
    [ignored, 'export const generated = true;'],
    ['packages/web/package.json', '{"dependencies":{"next":"16.4.6"}}'],
    [route, fullRoute],
    [
      caller,
      "import { claimJob } from '../../jobs/src/queue';\nexport { type Other } from '../../jobs/src/unrelated';\nexport function dispatch(){ return claimJob(); }",
    ],
    [declaration, '// Job declaration\nexport function claimJob(){ return 1; }'],
    [alternative, 'export function claimJob(){ return 2; }'],
    [disjoint, 'export const repositoryInternal = true;'],
    [
      'packages/web/tsconfig.json',
      '{"compilerOptions":{"moduleSuffixes":[".native",""]},"include":["src"]}',
    ],
    ['packages/web/tsconfig.internal.json', '{"include":["internal"]}'],
    ['packages/jobs/tsconfig.json', '{"include":["src"]}'],
    [excluded, '/** EXCLUDED_INDEX_DOCUMENT */'],
    [unrelated, 'export type Other = string;'],
    ['packages/jobs/package.json', '{"name":"@sample/jobs"}'],
  ]);
  const sourceEvidence = (id: string, path: string, substring: string) => {
    const text = content.get(path);
    if (!text) throw new Error('Missing fixture file.');
    const startByte = text.indexOf(substring);
    if (startByte < 0) throw new Error('Missing fixture evidence.');
    return {
      id,
      path,
      startByte,
      endByte: startByte + substring.length,
      fileSha256: extractionDigest(text),
    };
  };
  const tracked = [...content.keys()].map((path) => ({
    path: GitTreePath.fromText(path),
    mode: '100644' as const,
    objectId: 'b'.repeat(40),
  }));
  const artifacts = new LocalExtractionArtifacts(temp);
  const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
  const inventory = await write(tracked);
  const readPinned = vi.fn(({ path }: { readonly path: { readonly value: string } }) => {
    const text = content.get(path.value);
    return Promise.resolve(text === undefined ? undefined : Buffer.from(text));
  });
  try {
    const bundle = await ExtractionBundle.load(root, {
      artifacts,
      source: {
        inventory: () => Promise.resolve(inventory),
        readInventory: () => Promise.resolve(tracked),
        readFile: readPinned,
      },
    });
    const verify = new ExtractionVerifier(bundle, artifacts);
    const commit = 'a'.repeat(40);
    const run = {
      workspaceId: 'sample',
      runId: 'fixture-run',
      source: {
        commit,
        branch: 'main',
        sourceCodeRepository: {
          id: 'example/sample',
          owner: 'example',
          name: 'sample',
          url: 'https://github.com/example/sample',
        },
      },
    };
    const unfiltered = Buffer.from('SCIP with EXCLUDED_INDEX_DOCUMENT and source documentation');
    const rawIndex = await artifacts.write(unfiltered);
    const scopes = [
      {
        id: 'excluded:storybook',
        project: 'storybook',
        status: 'unexamined',
        reason: 'excluded-by-narysignore',
        index: null,
      },
      ...Array.from({ length: 64 }, (_, position) => ({
        id: `unsupported:${position}`,
        project: `unsupported-${position}`,
        status: 'unsupported',
        reason: 'unsupported-language',
        index: null,
      })),
      ...(
        [
          [
            'packages/web',
            'packages/web/tsconfig.json',
            [caller, route, ignored],
            [{ from: caller, to: declaration, specifier }],
          ],
          [
            'packages/jobs',
            'packages/jobs/tsconfig.json',
            [declaration, alternative, unrelated],
            [],
          ],
          [
            'packages/web/tsconfig.internal.json',
            'packages/web/tsconfig.internal.json',
            [disjoint],
            [],
          ],
        ] as const
      ).map(([project, config, sourcePaths, imports]) => ({
        id: `typescript:${project}`,
        project,
        config,
        sourcePaths,
        imports,
        status: 'checked',
        reason: null,
        index: rawIndex,
      })),
    ];
    const indexed: IndexedRevision = {
      run,
      inventory,
      index: await write({ version: 2, run, inventory, scopes }),
      registry: bundle.registry,
      projectScopeIds: scopes.map((scope) => scope.id),
    };
    const plan = await bundle.plan(indexed, signal);
    expect(plan.filter(({ status }) => status === AnalysisScopeStatus.Queued)).toHaveLength(3);
    expect(plan.find(({ label }) => label === 'storybook')).toMatchObject({
      status: AnalysisScopeStatus.Unexamined,
      reason: 'excluded-by-narysignore',
    });
    const scope = plan.find((candidate) => candidate.label === 'packages/web');
    const internal = plan.find(
      (candidate) => candidate.label === 'packages/web/tsconfig.internal.json',
    );
    if (!internal) throw new Error('Missing disjoint project.');
    const internalAttempt = await bundle.prepare(indexed, internal, null, signal);
    expect([...(await bundle.request(internalAttempt)).scope.allowedPaths].sort()).toEqual([
      disjoint,
      'packages/web/package.json',
      'packages/web/tsconfig.internal.json',
    ]);
    if (!scope) throw new Error('Missing indexed web scope.');
    const selectionAttempt = await bundle.prepare(indexed, scope, null, signal);
    const backend = bundle.modules.get('backend');
    if (!backend) throw new Error('Missing released backend ontology.');
    const selectRequest = await bundle.request(selectionAttempt);
    expect(selectRequest.scope.allowedPaths).toContain(declaration);
    expect(selectRequest.scope.allowedPaths).not.toContain(alternative);
    expect(selectRequest.scope.allowedPaths).not.toContain(unrelated);
    expect(selectRequest.scope.allowedPaths).not.toContain(excluded);
    expect(selectRequest.scope.allowedPaths).not.toContain(disjoint);
    expect(selectRequest.scope.allowedPaths).not.toContain('packages/web/tsconfig.internal.json');
    expect(selectRequest.scope.allowedPaths).not.toContain(ignored);
    readPinned.mockClear();
    const staged = await bundle.stage(selectionAttempt, signal);
    expect(readPinned).not.toHaveBeenCalled();
    expect(
      JSON.parse(new TextDecoder().decode(staged.get('/workspace/inputs/request.json'))),
    ).toHaveProperty(
      'competencyQuestions',
      expect.arrayContaining([expect.stringMatching(/26 lines.*4500 characters/)]),
    );
    expect(staged.has('/workspace/inputs/project.scip')).toBe(false);
    expect(
      [...staged.values()].some((bytes) => Buffer.from(bytes).includes('EXCLUDED_INDEX_DOCUMENT')),
    ).toBe(false);
    const scopedIndex = staged.get('/workspace/inputs/project-imports.json');
    if (!scopedIndex) throw new Error('Missing scoped import index.');
    expect(JSON.parse(Buffer.from(scopedIndex).toString())).toMatchObject({
      commit,
      links: [{ from: caller, to: declaration, specifier }],
    });
    const stageWithIndexes = async (indexes: ExtractionRequest['indexes']) => {
      const { requestDigest, ...request } = JSON.parse(
        Buffer.from(await artifacts.read(selectionAttempt.request)).toString(),
      ) as ExtractionRequest;
      expect(requestDigest).toBe(selectRequest.requestDigest);
      const replacement = { ...request, indexes };
      return bundle.stage(
        {
          ...selectionAttempt,
          request: await write({
            ...replacement,
            requestDigest: extractionDigest(canonicalExtractionJson(replacement)),
          }),
        },
        signal,
      );
    };
    await expect(
      stageWithIndexes([{ path: 'inputs/project.scip', digest: rawIndex }]),
    ).rejects.toThrow('Unscoped extraction index');
    const outsideScope = await write({
      version: 2,
      commit,
      links: [{ from: caller, to: excluded, specifier }],
    });
    await expect(
      stageWithIndexes([{ path: 'inputs/project-imports.json', digest: outsideScope }]),
    ).rejects.toThrow('outside this task');
    const envelope = (request: typeof selectRequest) => ({
      schemaVersion: 1,
      runId: request.runId,
      taskId: request.taskId,
      attemptId: request.attemptId,
      source: request.source,
      registryDigest: request.registryDigest,
      requestDigest: request.requestDigest,
    });
    const selectionResult = {
      ...envelope(selectRequest),
      scopes: [{ id: scope.id, root: scope.root, kind: 'typescript-project' }],
      decisions: [
        {
          scopeId: scope.id,
          module: { id: backend.id, version: backend.version, digest: backend.digest },
          basis: 'direct-evidence',
          status: 'selected',
          reason: 'The project exports an HTTP handler.',
          evidenceIds: ['entry'],
        },
      ],
      evidence: [sourceEvidence('entry', route, acceptedRouteSpan)],
      gaps: [],
    };
    const selection = await write(selectionResult);
    const turn = {
      sessionId: 'session',
      turnId: 'root',
      artifactPath: '/workspace/outputs/selection.json',
    };
    expect(
      await verify.verifySelection(
        { indexed, attempt: selectionAttempt, turn, artifact: selection },
        signal,
      ),
    ).toBe(true);
    const oversizedSelection = await write({
      ...selectionResult,
      evidence: [sourceEvidence('entry', route, fullRoute)],
    });
    expect(
      await verify.verifySelection(
        { indexed, attempt: selectionAttempt, turn, artifact: oversizedSelection },
        signal,
      ),
    ).toBe(false);
    const attempt = await bundle.prepare(indexed, scope, selection, signal);
    const request = await bundle.request(attempt);
    const extractionFiles = await bundle.stage(attempt, signal);
    const extractionIndex = extractionFiles.get('/workspace/inputs/project-imports.json');
    if (!extractionIndex) throw new Error('Missing extraction import index.');
    const locator = (path: string, text: string) => {
      const { startByte, endByte, fileSha256 } = sourceEvidence('locator', path, text);
      return { path, startByte, endByte, fileSha256 };
    };
    const invocation = locator(caller, 'claimJob(');
    expect(JSON.parse(Buffer.from(extractionIndex).toString())).toMatchObject({
      callCandidates: [
        {
          caller: 'dispatch',
          callee: 'claimJob',
          writtenTarget: 'claimJob',
          invocation,
          reference: { ...invocation, endByte: invocation.endByte - 1 },
          declaration: locator(declaration, 'export function claimJob(){'),
        },
      ],
    });
    const proof = (id: string) => [{ evidenceId: id, role: vocab.source }];
    const node = (id: string, type: string, evidenceId: string, attributes = {}) => ({
      id,
      moduleId: 'backend',
      ruleId: type,
      typeIris: [type],
      label: id,
      identity: { scheme: 'source-occurrence-v1', key: { evidenceId } },
      attributes,
      evidenceLinks: proof(evidenceId),
    });
    const claim = (id: string, predicateIri: string, targetId: string, evidenceId: string) => ({
      id,
      moduleId: 'backend',
      ruleId: predicateIri,
      predicateIri,
      sourceId: 'binding',
      targetId,
      occurrenceKey: { id },
      basis: 'possible-behavior',
      qualifiers: {},
      evidenceLinks: proof(evidenceId),
    });
    const fragment = {
      ...envelope(request),
      scopeId: scope.id,
      selectionDigest: selection,
      status: 'complete-for-scope',
      evidence: [
        sourceEvidence('invocation', caller, 'claimJob()'),
        sourceEvidence('written-text', caller, 'claimJob()'),
        sourceEvidence('implementation', declaration, 'export function claimJob(){ return 1; }'),
      ],
      nodes: [
        node('binding', vocab.binding, 'invocation', { [vocab.bindingLevel]: 'implementation' }),
        node('target', vocab.callable, 'implementation'),
        node('written', vocab.written, 'written-text', { [vocab.writtenText]: 'claimJob' }),
      ],
      claims: [
        claim('callable', vocab.hasCallable, 'target', 'invocation'),
        claim('written-reference', vocab.hasWritten, 'written', 'written-text'),
      ],
      dependencies: [],
      unresolved: [],
      limitations: [],
      coverage: [
        {
          scopeId: scope.id,
          seedId: 'source',
          moduleId: 'backend',
          status: 'examined',
          reason: 'Checked direct binding.',
        },
      ],
    };
    const check = async (value: unknown) =>
      verify.verifyFragment(
        {
          indexed,
          attempt,
          turn: { ...turn, artifactPath: `/workspace/outputs/fragment-${attempt.taskId}.json` },
          artifact: await write(value),
        },
        signal,
      );
    const checked = await check(fragment);
    expect(checked).toMatchObject({
      complete: true,
      map: { commit, relationships: [{ kind: 'Calls' }] },
    });
    expect(
      checked?.map.observations.find((item) => item.title === 'dispatch calls claimJob'),
    ).toMatchObject({
      scopeId: scope.id,
      status: 'supported',
      evidence: { path: caller, revision: commit },
      targetEvidence: { path: declaration, revision: commit },
    });
    const expandedCitation = await check({
      ...fragment,
      evidence: fragment.evidence.map((item) =>
        item.id === 'implementation' ? { ...item, startByte: 0 } : item,
      ),
    });
    expect(expandedCitation?.map.elements.map(({ id }) => id)).toEqual(
      checked?.map.elements.map(({ id }) => id),
    );
    expect(
      await check({
        ...fragment,
        unresolved: [
          {
            id: 'contradiction',
            moduleId: 'backend',
            ruleId: vocab.hasCallable,
            predicateIri: vocab.hasCallable,
            sourceId: 'binding',
            evidenceLinks: proof('invocation'),
            reason: 'conflicting-evidence',
            detail: 'The callable has conflicting evidence.',
          },
        ],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        nodes: [...fragment.nodes, node('duplicate-binding', vocab.binding, 'invocation')],
        unresolved: [
          {
            id: 'alternate-binding',
            moduleId: 'backend',
            ruleId: vocab.hasCallable,
            predicateIri: vocab.hasCallable,
            sourceId: 'duplicate-binding',
            evidenceLinks: proof('implementation'),
            reason: 'conflicting-evidence',
            detail: 'The callable has conflicting evidence.',
          },
        ],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        status: 'blocked',
        limitations: ['The scope was not examined.'],
        claims: [],
        nodes: [],
        evidence: [],
        coverage: [{ ...fragment.coverage[0], status: 'unexamined' }],
      }),
    ).toMatchObject({ complete: false, unexamined: true, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        status: 'blocked',
        limitations: ['The scope was not examined.'],
        claims: [],
        nodes: [],
        evidence: [],
        coverage: [],
      }),
    ).toMatchObject({ complete: false, unexamined: true, map: { relationships: [] } });
    const gap = {
      scopeId: scope.id,
      seedId: 'frontend-seed',
      moduleId: 'frontend',
      status: 'blocked',
      reason: 'No browser entry found.',
    };
    expect(await check({ ...fragment, coverage: [...fragment.coverage, gap] })).toMatchObject({
      complete: false,
      map: { relationships: [{ kind: 'Calls' }] },
    });
    expect(
      await check({
        ...fragment,
        coverage: [...fragment.coverage, { ...gap, status: 'partial' }],
      }),
    ).toBeUndefined();
    expect(
      await check({
        ...fragment,
        claims: fragment.claims.map((item) => ({
          ...item,
          basis: 'declaration',
          qualifiers: { bindingLevel: 'implementation' },
        })),
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({ ...fragment, source: { ...fragment.source, revision: 'c'.repeat(40) } }),
    ).toBeUndefined();
    expect(
      await check({
        ...fragment,
        evidence: fragment.evidence.map((item) =>
          item.id === 'implementation' ? { ...item, fileSha256: 'c'.repeat(64) } : item,
        ),
      }),
    ).toBeUndefined();
    expect(await check({ ...fragment, claims: fragment.claims.slice(0, 1) })).toMatchObject({
      complete: false,
      map: { relationships: [] },
    });
    expect(
      await check({
        ...fragment,
        claims: [],
        nodes: [],
        status: 'partial',
        limitations: ['Unresolved runtime target.'],
        coverage: [],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
