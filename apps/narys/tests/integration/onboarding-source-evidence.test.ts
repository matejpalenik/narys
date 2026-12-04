import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import {
  extractionOutputPath,
  type TaskAttempt,
} from '../../src/feature/architecture/application/extraction-ports';
import { OntologyEvidenceChecker } from '../../src/feature/architecture/infrastructure/analysis/ontology-evidence-checker';
import {
  ExtractionBundle,
  extractionDigest,
} from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { ExtractionVerifier } from '../../src/feature/architecture/infrastructure/analysis/extraction-verifier';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { onboardingClaimRules } from '../../src/feature/architecture/infrastructure/analysis/onboarding-claim-rules';
import {
  registeredSqliteMigrations,
  sqliteSchemaChanges,
} from '../../src/feature/architecture/infrastructure/analysis/sqlite-ddl-evidence';

const root = 'apps/web';
const route = root + '/src/app/api/jobs/[id]/route.ts';
const page = root + '/src/app/page.tsx';
const form = root + '/src/form.tsx';
const browserSource = new Map([
  [root + '/package.json', '{"dependencies":{"next":"16"}}'],
  [page, "import { Form } from '../form'; export default function Page() { return <Form />; }"],
  [
    form,
    "'use client'; export function Form() { return <button onClick={() => submit('example')}/>; } function submit(id: string) { return fetch('/api/jobs/' + encodeURIComponent(id), { method: 'POST' }); }",
  ],
  [route, 'export async function POST(request: Request) { return new Response(); }'],
]);

it('checks literal SQLite schema changes at exact UTF-8 ranges in registered migration order', () => {
  const sql = [
    '-- Québec: CREATE TABLE phantom (id);',
    "SELECT 'CREATE TABLE phantom (id);';",
    '/* CREATE INDEX phantom ON tasks (id); */',
    "CREATE TABLE `tasks` (id INTEGER PRIMARY KEY, label TEXT DEFAULT 'semi;colon');",
    'CREATE UNIQUE INDEX "task-label" ON [tasks] (label);',
    'ALTER TABLE "tasks" ADD COLUMN state TEXT NOT NULL;',
  ].join('\n');
  const result = sqliteSchemaChanges(sql);
  expect(result).toMatchObject([
    { kind: 'creates-table', table: 'tasks', name: 'tasks' },
    { kind: 'creates-index', table: 'tasks', name: 'task-label' },
    { kind: 'alters-table', table: 'tasks', name: 'state' },
  ]);
  expect(
    result.map(({ startByte, endByte }) =>
      Buffer.from(sql).subarray(startByte, endByte).toString(),
    ),
  ).toEqual([
    "CREATE TABLE `tasks` (id INTEGER PRIMARY KEY, label TEXT DEFAULT 'semi;colon')",
    'CREATE UNIQUE INDEX "task-label" ON [tasks] (label)',
    'ALTER TABLE "tasks" ADD COLUMN state TEXT NOT NULL',
  ]);
  const entries = [
    { idx: 0, when: 1, tag: '0000_baseline' },
    { idx: 1, when: 2, tag: '0001_tasks' },
  ];
  expect(registeredSqliteMigrations(JSON.stringify({ dialect: 'sqlite', entries }))).toEqual([
    '0000_baseline.sql',
    '0001_tasks.sql',
  ]);
  expect(
    registeredSqliteMigrations(
      JSON.stringify({ dialect: 'sqlite', entries: [...entries].reverse() }),
    ),
  ).toEqual([]);
  expect(sqliteSchemaChanges('/* unclosed CREATE TABLE phantom (id);')).toEqual([]);
});

it('checks SQLite column, constraint, and index declarations on their canonical table', () => {
  const path = 'apps/store/schema.ts';
  const source = `import { sqliteTable, integer, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
    const jobs = sqliteTable('jobs', { id: integer('job_id').primaryKey(), label: text('label').notNull().unique() },
      (row) => [uniqueIndex('jobs_by_label').on(row.label), uniqueIndex('foreign_lookup').on(other.label)]);
    const other = sqliteTable('jobs', { label: text('other_label') });`;
  const firstTable = source.indexOf("sqliteTable('jobs'");
  const checker = new OntologyEvidenceChecker(new Map([[path, source]]));
  const details = checker.sqliteTableDetails({
    path,
    startByte: firstTable,
    endByte: firstTable + 18,
  });
  expect(details.map(({ kind, name }) => [kind, name])).toEqual([
    ['column', 'job_id'],
    ['constraint', 'Primary key on job_id'],
    ['column', 'label'],
    ['constraint', 'Unique on label'],
    ['constraint', 'Not null on label'],
    ['index', 'jobs_by_label'],
  ]);
  expect(checker.sqliteTableDetails({ path, startByte: 0, endByte: source.length })).toEqual([]);
});

it('binds a registered Fastify route to its own SQLite transaction', () => {
  const root = 'services/tasks';
  const path = `${root}/server.ts`;
  const text = `import Fastify from 'fastify';
    import Database from 'better-sqlite3';
    import { drizzle } from 'drizzle-orm/better-sqlite3';
    import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
    import { z } from 'zod';
    const settings = z.object({ DATABASE_PATH: z.string().trim().min(1) });
    const queue = sqliteTable('task_queue', { workspaceId: text('workspace_id'), commit: text('commit'),
      status: text('status'), phase: text('phase'), nextAttemptAt: integer('next_attempt_at') });
    class Store {
      db;
      constructor(connection) { this.db = drizzle(connection); }
      static open(path) { return new Store(new Database(path)); }
    }
    function create(state) { return { state }; }
    function save(input) {
      const { aggregate } = input;
      const storage = Store.open(settings.parse(process.env).DATABASE_PATH);
      return storage.db.transaction((tx) => {
        if (aggregate.state.trackedBranch !== undefined)
          tx.insert(queue).values({ workspaceId: aggregate.state.id, commit: aggregate.state.initialRevision,
            status: 'queued', phase: 'inventory', nextAttemptAt: Date.now() }).run();
      });
    }
    function setup(request) {
      return save({ aggregate: create({ id: request.body.id, trackedBranch: request.body.branch, initialRevision: request.body.commit }) });
    }
    const app = Fastify();
    const unrelated = Fastify();
    app.post('/tasks', setup);
    app.listen({ port: 4000 });`;
  const handoffs = (source: string) => {
    const pinned = new Map([
      [path, source],
      [`${root}/package.json`, '{"dependencies":{"fastify":"5"}}'],
    ]);
    return new OntologyEvidenceChecker(pinned).onboardingHandoffs(root, pinned);
  };
  const [write] = handoffs(text);
  expect(write).toMatchObject({
    kind: 'api-sqlite',
    source: { label: 'POST /tasks' },
    target: { label: 'task_queue' },
  });
  expect(write?.evidence.map(({ role }) => role)).toEqual(
    expect.arrayContaining(['route-registration', 'transaction', 'write-effect', 'table-binding']),
  );
  expect(handoffs(text.replace('app.listen', 'unrelated.listen'))).toEqual([]);
  expect(handoffs(text.replace('tx.insert', 'storage.db.insert'))).toEqual([]);
  expect(handoffs(text.replace("phase: 'inventory'", "phase: 'merge-scan'"))).toEqual([]);
});

it('checks a rendered client request against the effective route of the same application', () => {
  const proofs = (files: ReadonlyMap<string, string>) =>
    new OntologyEvidenceChecker(files).onboardingHandoffs(root, files);
  expect(proofs(browserSource)).toMatchObject([
    { kind: 'browser-api', target: { label: 'POST /api/jobs/[id]' } },
  ]);
  expect(proofs(new Map(browserSource).set(root + '/package.json', '{}'))).toEqual([]);
  const outside = new Map(browserSource);
  const ownRoute = outside.get(route) ?? '';
  outside.delete(route);
  outside.set(route.replace(root, 'apps/other'), ownRoute);
  expect(proofs(outside)).toEqual([]);
  expect(proofs(new Map(browserSource).set(route, ownRoute.replace('POST', 'GET')))).toEqual([]);
  expect(
    proofs(new Map(browserSource).set(page, 'export default function Page() { return null; }')),
  ).toEqual([]);
});

it.each([
  [
    'an unused JSX value',
    page,
    "import { Form } from '../form'; export default function Page() { const unused = <Form />; return null; }",
  ],
  [
    'an unreachable click callback',
    form,
    "'use client'; export function Form() { return <button onClick={() => { if (false) submit('example'); }}/>; } function submit(id: string) { return fetch('/api/jobs/' + encodeURIComponent(id), { method: 'POST' }); }",
  ],
  [
    'a custom component that discards the callback',
    form,
    "'use client'; export function Form() { return <Control onSubmit={() => submit('example')}/>; } function Control({ onSubmit }) { return <div/>; } function submit(id: string) { return fetch('/api/jobs/' + encodeURIComponent(id), { method: 'POST' }); }",
  ],
  [
    'a permanently disabled button',
    form,
    "'use client'; export function Form() { return <button disabled onClick={() => submit('example')}/>; } function submit(id: string) { return fetch('/api/jobs/' + encodeURIComponent(id), { method: 'POST' }); }",
  ],
  [
    'an incompatible routing base path',
    root + '/next.config.mjs',
    "export default { basePath: '/console' };",
  ],
  [
    'a local encoder that inserts a path separator',
    form,
    `${browserSource.get(form)} function encodeURIComponent() { return 'a/b'; }`,
  ],
  [
    'an empty required route segment',
    form,
    browserSource.get(form)?.replace("submit('example')", "submit('')") ?? '',
  ],
  [
    'a dot segment that the browser resolves above the route',
    form,
    browserSource.get(form)?.replace("'/api/jobs/' + encodeURIComponent(id)", "'/api/jobs/..'") ??
      '',
  ],
  [
    'a string helper that always returns an empty segment',
    form,
    (browserSource.get(form)?.replace('encodeURIComponent(id)', 'encodeURIComponent(empty())') ??
      '') + " function empty(): string { return ''; }",
  ],
])('does not prove a browser handoff from %s', (_label, path, source) => {
  const files = new Map(browserSource).set(path, source);
  expect(new OntologyEvidenceChecker(files).onboardingHandoffs(root, files)).toEqual([]);
});

const pinnedCheckout = process.env.NARYS_TEST_ONBOARDING_CHECKOUT;

function pinnedSources(revision: string) {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      cwd: fileURLToPath(new URL('../../../..', import.meta.url)),
    });
  const entries = git('ls-tree', '-r', '--name-only', revision, 'apps/narys')
    .trimEnd()
    .split('\n')
    .filter((path) => /(?:\.tsx?$|\/package\.json$)/.test(path) && !path.includes('/tests/'));
  const source = new Map(entries.map((path) => [path, git('show', revision + ':' + path)]));
  const links = entries.flatMap((from) =>
    [
      ...(source.get(from) ?? '').matchAll(/(?:from\s+|import\s+)['"]((?:@\/|\.)[^'"]+)['"]/g),
    ].flatMap(([, specifier]) => {
      if (!specifier) return [];
      const base = specifier.startsWith('@/')
        ? 'apps/narys/src/' + specifier.slice(2)
        : posix.join(posix.dirname(from), specifier);
      const to = [base + '.ts', base + '.tsx', base + '/index.ts'].find((name) => source.has(name));
      return to ? [{ from, to, specifier }] : [];
    }),
  );
  return { entries, source, links };
}

it('binds the pinned migration runner to the application database before reading DDL', () => {
  const { source, links } = pinnedSources('0c4ec008b730e607aa58bcb43212d422bc569111');
  const replay = (files: ReadonlyMap<string, string>) =>
    new OntologyEvidenceChecker(files, links)
      .onboardingHandoffs('apps/narys', files, true)
      .find(
        ({ kind, target }) => kind === 'api-sqlite' && target.label === 'repository_analysis_run',
      )?.sqliteMigration;
  expect(replay(source)).toMatchObject({
    directory: 'apps/narys/src/feature/architecture/infrastructure/migrations/sqlite',
    command: { path: 'apps/narys/scripts/migrate.ts' },
  });
  const path = 'apps/narys/scripts/migrate.ts';
  const script = source.get(path);
  if (!script) throw new Error('Missing pinned migration script.');
  const wrongDatabase = new Map(source).set(
    path,
    script.replace('Environment.parse(process.env).DATABASE_PATH', "'/tmp/sibling.sqlite'"),
  );
  expect(replay(wrongDatabase)).toBeUndefined();
}, 30_000);

it('checks all four workflows and rejects mismatched pinned bindings', () => {
  const { entries, source, links } = pinnedSources('d97c1c0e46634dc8ca5f211747c62a37edd71da2');
  const replay = (content: ReadonlyMap<string, string>) =>
    new OntologyEvidenceChecker(content, links)
      .onboardingHandoffs('apps/narys', content)
      .map(({ kind }) => kind);
  expect(replay(source)).toEqual(
    expect.arrayContaining([
      'pinned-inventory',
      'sign-in-provider',
      'workspace-session',
      'protected-workspace-read',
      'workspace-configure-guard',
      'managed-provider',
      'sealed-publication',
    ]),
  );
  for (const [file, before, after, kind] of [
    [
      '/pinned-git-source.ts',
      "'--full-tree', '-z', run.source.commit",
      "'--full-tree', '-z', 'HEAD'",
      'pinned-inventory',
    ],
    [
      '/pinned-git-source.ts',
      '          entries,\n',
      '          entries: [],\n',
      'pinned-inventory',
    ],
    ['/workspace-entry.tsx', '{action}', '<span />', 'sign-in-provider'],
    [
      '/api/workspaces/[workspaceId]/view/route.ts',
      'createWorkspaceRequestServices(request.headers)',
      'createWorkspaceRequestServices(new Headers())',
      'workspace-session',
    ],
    [
      '/workspace-queries.ts',
      "permission: 'read'",
      "permission: 'maintain'",
      'protected-workspace-read',
    ],
    [
      '/workspace-commands.ts',
      "permission: 'configure'",
      "permission: 'read'",
      'workspace-configure-guard',
    ],
    [
      '/workspace-commands.ts',
      "permission.grant.role !== 'maintainer'",
      "permission.grant.role !== 'viewer'",
      'workspace-configure-guard',
    ],
    [
      '/api/workspaces/[workspaceId]/setup/route.ts',
      'services.session?.sessionId ?? null',
      'null',
      'workspace-configure-guard',
    ],
    [
      '/managed-codex-adapter.ts',
      'entry.turn_id === turn.turnId && entry.path === turn.artifactPath',
      'entry.turn_id !== turn.turnId && entry.path === turn.artifactPath',
      'sealed-publication',
    ],
    [
      '/extraction-store-sqlite.ts',
      '      isNull(architectureWorkspace.currentRevision),\n    );',
      '    );',
      'sealed-publication',
    ],
  ] as const) {
    const path = entries.find((name) => name.endsWith(file));
    if (!path) throw new Error('Missing pinned source: ' + file);
    const changed = new Map(source);
    const original = changed.get(path) ?? '';
    expect(original).toContain(before);
    changed.set(path, original.replace(before, after));
    const proofs = replay(changed);
    expect(proofs, file + ' · ' + before).not.toContain(kind);
    expect(proofs).toContain('browser-api');
  }
}, 35_000);
it('requires separate webhook, receipt and scan proofs in the single-session source', () => {
  const { entries, source, links } = pinnedSources('0c4ec008b730e607aa58bcb43212d422bc569111');
  const replay = (files: ReadonlyMap<string, string>) =>
    new OntologyEvidenceChecker(files, links)
      .onboardingHandoffs('apps/narys', files, true)
      .map(({ kind }) => kind);
  expect(replay(source)).toEqual(
    expect.arrayContaining([
      'webhook-event',
      'webhook-receipt',
      'receipt-trigger',
      'trigger-eligibility',
      'merge-scan-attempt',
    ]),
  );
  for (const [file, before, after, kind] of [
    [
      '/github-webhook.ts',
      "event !== 'push' && event !== 'pull_request'",
      "event !== 'deployment' && event !== 'pull_request'",
      'webhook-event',
    ],
    [
      '/github-webhook.ts',
      'repository.full_name.toLowerCase() !== target.repositoryId',
      'repository.full_name.toLowerCase() === target.repositoryId',
      'webhook-receipt',
    ],
    [
      '/merge-store-sqlite.ts',
      'deliveryId: signal.deliveryId',
      "deliveryId: 'unrelated-delivery'",
      'webhook-receipt',
    ],
    [
      '/merge-store-sqlite.ts',
      'gt(githubDelivery.sequence, scan.watermark)',
      'lte(githubDelivery.sequence, scan.watermark)',
      'receipt-trigger',
    ],
    [
      '/merge-store-sqlite.ts',
      'pending.length === 0 && scan.nextScanAt > now',
      'pending.length > 0 && scan.nextScanAt > now',
      'trigger-eligibility',
    ],
    [
      '/merge-store-sqlite.ts',
      'leaseToken: token, leaseExpiresAt: now + leaseDurationMs',
      'leaseToken: token, leaseExpiresAt: now',
      'merge-scan-attempt',
    ],
  ] as const) {
    const path = entries.find((name) => name.endsWith(file));
    if (!path) throw new Error('Missing pinned event evidence: ' + file);
    const original = source.get(path) ?? '';
    expect(original).toContain(before);
    const changed = new Map(source).set(path, original.replace(before, after));
    const proofs = replay(changed);
    expect(proofs, file + ' · ' + before).not.toContain(kind);
    expect(proofs).toContain('sqlite-worker');
  }
}, 35_000);

const pin = '47b43af34620cc2165036e130fea7a762e7ba190';
it.runIf(Boolean(pinnedCheckout))(
  'checks the four ontology handoffs in the pinned Narys tree',
  () => {
    const read = (...args: string[]) =>
      execFileSync('git', ['-C', pinnedCheckout ?? '', ...args], { encoding: 'utf8' });
    const files = read('ls-tree', '-r', '--name-only', pin, '--', 'apps/narys')
      .trim()
      .split('\n')
      .filter((name) => /(?:\.tsx?$|\/package\.json$)/.test(name) && !name.includes('/tests/'));
    const source = new Map(files.map((file) => [file, read('show', pin + ':' + file)]));
    const links = files.flatMap((from) =>
      [
        ...(source.get(from) ?? '').matchAll(/(?:from\s+|import\s+)['"]((?:@\/|\.)[^'"]+)['"]/g),
      ].flatMap(([, specifier]) => {
        if (!specifier) return [];
        const base = specifier.startsWith('@/')
          ? 'apps/narys/src/' + specifier.slice(2)
          : posix.join(posix.dirname(from), specifier);
        const to = [base + '.ts', base + '.tsx', base + '/index.ts'].find((name) =>
          source.has(name),
        );
        return to ? [{ from, to, specifier }] : [];
      }),
    );
    const replay = (source: ReadonlyMap<string, string>) =>
      new OntologyEvidenceChecker(source, links).onboardingHandoffs('apps/narys', source);
    expect(replay(source).map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['browser-api', 'api-sqlite', 'sqlite-worker', 'worker-github']),
    );
    const change = (suffix: string, from: string, to: string) => {
      const changed = new Map(source);
      const path = files.find((path) => path.endsWith(suffix));
      if (!path) throw new Error('Missing fixture ' + suffix);
      const text = changed.get(path) ?? '';
      expect(text).toContain(from);
      changed.set(path, text.replace(from, to));
      return replay(changed).map(({ kind }) => kind);
    };
    expect(
      change(
        '/workspace-publication-writer-sqlite.ts',
        '.insert(repositoryAnalysisRun)',
        '.insert(analysisJob)',
      ),
    ).not.toContain('api-sqlite');
    expect(
      change(
        '/setup/route.ts',
        '  const { workspaceId }',
        '  return new Response();\n  const { workspaceId }',
      ),
    ).not.toContain('api-sqlite');
    expect(change('/repository-onboarding.tsx', 'onConfirm();', 'void onConfirm;')).not.toContain(
      'browser-api',
    );
    expect(
      change('/workspace-commands.ts', 'trackedBranch: branch.value,', 'trackedBranch: undefined,'),
    ).not.toContain('api-sqlite');
    expect(
      change(
        '/repository-analysis-store-sqlite.ts',
        'eq(architectureWorkspace.initialRevision, repositoryAnalysisRun.commit)',
        'eq(architectureWorkspace.initialRevision, repositoryAnalysisRun.id)',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/repository-analysis-store-sqlite.ts',
        'workspaceId === undefined\n',
        "eq(repositoryAnalysisRun.id, 'first'),\n              eq(repositoryAnalysisRun.id, 'second'),\n              workspaceId === undefined\n",
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/analysis-worker-runtime.ts',
        'resolve(process.cwd(), environment.DATABASE_PATH)',
        'resolve(process.cwd(), environment.GITHUB_APP_ID)',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/database-sqlite.ts',
        'new Database(path, { fileMustExist, timeout: 1000 })',
        "new Database(process.argv[1]?.includes('worker-once') ? path + '.worker' : path, { fileMustExist, timeout: 1000 })",
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/repository-analysis-store-sqlite.ts',
        'lte(repositoryAnalysisRun.nextAttemptAt, now)',
        'lte(repositoryAnalysisRun.nextAttemptAt, -1)',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/repository-analysis-store-sqlite.ts',
        'leaseExpiresAt: now + analysisAttemptTimeoutMs + 10_000,',
        'leaseExpiresAt: null,',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/repository-analysis-store-sqlite.ts',
        'row.workspace.trackedBranch === null',
        'row.workspace.trackedBranch !== null',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/repository-analysis.ts',
        '.leaseDue(input.now, input.workspaceId)',
        '.leaseDue(-1, input.workspaceId)',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change(
        '/github-app-token.ts',
        'https://api.github.com/app/installations/',
        'https://example.com/app/installations/',
      ),
    ).not.toContain('worker-github');
    expect(
      change('/pinned-git-source.ts', 'x-access-token:${token}', 'x-access-token:unrelated'),
    ).not.toContain('worker-github');
    expect(
      change(
        '/github-app-token.ts',
        'this.#token = token.data.token;',
        "this.#token = 'unrelated';",
      ),
    ).not.toContain('worker-github');
    expect(
      change('/github-app-token.ts', 'return token.data.token;', "return 'unrelated';"),
    ).not.toContain('worker-github');
    expect(
      change(
        '/workspace-publication-writer-sqlite.ts',
        'trackedBranch: aggregate.state.trackedBranch ?? null,',
        'trackedBranch: null,',
      ),
    ).not.toContain('sqlite-worker');
    expect(
      change('/pinned-git-source.ts', "GIT_CONFIG_COUNT: '1'", "GIT_CONFIG_COUNT: '0'"),
    ).not.toContain('worker-github');
    expect(
      change(
        '/pinned-git-source.ts',
        'http.https://github.com/.extraHeader',
        'http.https://example.com/.extraHeader',
      ),
    ).not.toContain('worker-github');
  },
  // This case rebuilds the pinned compiler program for each adverse source variant.
  45_000,
);

it.each(['two valid invocations', 'a dot-segment destination', 'an always-empty helper'] as const)(
  'checks a submitted Browser-to-API claim with %s',
  async (scenario) => {
    const directory = await mkdtemp(posix.join(tmpdir(), 'narys-invocations-'));
    try {
      const artifacts = new LocalExtractionArtifacts(directory);
      const save = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
      const inventory = await save([]);
      const original = new Map(browserSource).set(
        form,
        `
'use client';
export function Form() {
  return <><button onClick={() => submit('first')}/><button onClick={() => submit('second')}/></>;
}
function submit(id: string) { return fetch('/api/jobs/' + encodeURIComponent(id), { method: 'POST' }); }
`.trim(),
      );
      const contents = new Map(original);
      const originalForm = original.get(form) ?? '';
      const from = "'/api/jobs/' + encodeURIComponent(id)";
      const to =
        scenario === 'a dot-segment destination'
          ? "'/api/jobs/..'"
          : "'/api/jobs/' + encodeURIComponent(empty())";
      const editedAt = originalForm.indexOf(from);
      const delta = scenario === 'two valid invocations' ? 0 : to.length - from.length;
      if (scenario !== 'two valid invocations') {
        contents.set(
          form,
          originalForm.replace(from, to) +
            (scenario === 'an always-empty helper'
              ? "\nfunction empty(): string { return ''; }"
              : ''),
        );
      }
      const bundle = await ExtractionBundle.load(
        fileURLToPath(new URL('../../../..', import.meta.url)),
        {
          artifacts,
          source: {
            inventory: () => Promise.resolve(inventory),
            readInventory: () => Promise.resolve([]),
            readFile: ({ path }) => {
              const bytes = contents.get(path.value);
              return Promise.resolve(bytes === undefined ? undefined : Buffer.from(bytes));
            },
          },
        },
      );
      const commit = 'a'.repeat(40);
      const repository = {
        id: 'fixture/example',
        owner: 'fixture',
        name: 'example',
        url: 'https://github.com/fixture/example',
      };
      const run = {
        runId: 'fixture-run',
        workspaceId: 'fixture-workspace',
        source: { branch: 'main', commit, sourceCodeRepository: repository },
      };
      const rule = onboardingClaimRules['browser-api'];
      const proofs = new OntologyEvidenceChecker(original).onboardingHandoffs(root, original);
      expect(proofs).toHaveLength(2);
      const emitted = proofs.map((proof, index) => {
        const ranges = proof.evidence.map(({ role, ...span }, offset) => ({
          span: {
            ...span,
            startByte:
              span.path === form && span.startByte > editedAt
                ? span.startByte + delta
                : span.startByte,
            endByte:
              span.path === form && span.endByte > editedAt ? span.endByte + delta : span.endByte,
            id: `span-${index}-${offset}`,
            fileSha256: extractionDigest(contents.get(span.path) ?? ''),
          },
          role,
        }));
        const links = ranges.map(({ span, role }) => ({ evidenceId: span.id, role }));
        const nodes = [rule.from, rule.to].map(([moduleId, type, role], side) => {
          const id = `node-${index}-${side}`;
          return {
            id,
            moduleId,
            ruleId: type,
            typeIris: [type],
            identity: { scheme: 'source-occurrence-v1', key: { id } },
            label: id,
            attributes: {},
            evidenceLinks: links.filter((link) => link.role === role),
          };
        });
        return {
          ranges,
          nodes,
          claim: {
            id: `claim-${index}`,
            moduleId: rule.module,
            ruleId: rule.predicate,
            predicateIri: rule.predicate,
            sourceId: `node-${index}-0`,
            targetId: `node-${index}-1`,
            occurrenceKey: { index },
            basis: 'possible-behavior',
            qualifiers: {},
            evidenceLinks: links,
          },
        };
      });
      const evidence = emitted.flatMap(({ ranges }) => ranges.map(({ span }) => span));
      const first = evidence[0];
      if (!first) throw new Error('Expected request evidence.');
      const envelope = {
        schemaVersion: 1 as const,
        runId: run.runId,
        taskId: 'fixture-task',
        attemptId: 'fixture-attempt',
        source: { repositoryId: repository.id, revision: commit, snapshotDigest: inventory },
        registryDigest: bundle.registry,
        requestDigest: extractionDigest('request'),
      };
      const scope = { id: 'scope', root, allowedPaths: [...contents.keys()] };
      const selection = await save({
        ...envelope,
        scopes: [{ id: scope.id, root, kind: 'typescript-project' }],
        decisions: [...bundle.modules.values()].map(({ id, version, digest }) => ({
          scopeId: scope.id,
          module: { id, version, digest },
          basis: 'direct-evidence',
          status: 'selected',
          reason: 'Analyze the fixture source.',
          evidenceIds: [first.id],
        })),
        evidence: [first],
        gaps: [],
      });
      const attempt: TaskAttempt = {
        run,
        scopeId: scope.id,
        taskId: envelope.taskId,
        attemptId: envelope.attemptId,
        mode: 'extract',
        request: envelope.requestDigest,
        submissionKey: 'fixture',
        selection,
        sourceComplete: true,
        compilerAssignmentVersion: 2,
      };
      vi.spyOn(bundle, 'request').mockResolvedValue({
        ...envelope,
        mode: 'extract',
        scope,
        inventory: { path: 'inputs/inventory.json', digest: inventory },
        indexes: [],
        selection: { path: 'inputs/selection.json', digest: selection },
      });
      vi.spyOn(bundle, 'assigned').mockResolvedValue(true);
      vi.spyOn(bundle, 'compilerImports').mockResolvedValue([
        { from: page, to: form, specifier: '../form' },
      ]);
      vi.spyOn(bundle, 'source').mockImplementation((_request, _attempt, path) => {
        const bytes = contents.get(path);
        return Promise.resolve(bytes === undefined ? undefined : Buffer.from(bytes));
      });
      const artifact = await save({
        ...envelope,
        scopeId: scope.id,
        selectionDigest: selection,
        status: 'partial',
        nodes: emitted.flatMap(({ nodes }) => nodes),
        claims: emitted.map(({ claim }) => claim),
        evidence,
        dependencies: [],
        unresolved: [],
        coverage: [],
        limitations: ['Fixture exercises distinct occurrences.'],
      });
      const result = await new ExtractionVerifier(bundle, artifacts).verifyFragment(
        {
          indexed: { run, inventory, registry: bundle.registry, index: null, projectScopeIds: [] },
          attempt,
          artifact,
          turn: {
            sessionId: 'fixture-session',
            turnId: 'fixture-turn',
            artifactPath: extractionOutputPath(attempt),
          },
        },
        new AbortController().signal,
      );
      const edges = result?.map.relationships.filter(({ kind }) => kind === 'Can reach');
      if (scenario !== 'two valid invocations') {
        expect(edges).toEqual([]);
        expect(result?.complete).toBe(false);
        return;
      }
      expect(edges).toHaveLength(2);
      expect(new Set(edges?.map(({ sourceElementId }) => sourceElementId)).size).toBe(1);
      const tested = new Set(edges?.map(({ evidenceClaimId }) => evidenceClaimId));
      expect(
        result?.map.observations
          .filter(({ id }) => tested.has(id))
          .flatMap(
            ({ additionalEvidence }) =>
              additionalEvidence
                ?.filter(({ role }) => role === 'browser-invocation')
                .map(({ excerpt }) => excerpt) ?? [],
          )
          .sort(),
      ).toEqual(["submit('first')", "submit('second')"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
