import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import { GitHubDeliveryReceiver } from '../../src/feature/architecture/api/github-webhook';
import { MergeAnalysisWorker } from '../../src/feature/architecture/application/merge-analysis-worker';
import type {
  IntegrationDiscovery,
  IntegrationRepository,
  ReadIntegrationAt,
} from '../../src/feature/architecture/application/merge-ports';
import type {
  SourceCodeRepositoryDescriptor,
  RepositoryReadFile,
} from '../../src/feature/architecture/application/repository-reader';
import type { AccessGrant } from '../../src/feature/architecture/application/workspace-access';
import {
  GitHubSignalKind,
  type TrackedIntegration,
} from '../../src/feature/architecture/domain/integration';
import {
  session,
  user,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import {
  architecturePublication,
  architectureWorkspace,
  githubDelivery,
  mergeIntegration,
  mergeScan,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { IntegrationSourceChecker } from '../../src/feature/architecture/infrastructure/analysis/integration-source-checker';
import { GitHubIntegrationHistory } from '../../src/feature/architecture/infrastructure/github/github-integration-history';
import { GitHubRepositoryReader } from '../../src/feature/architecture/infrastructure/github/github-api';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteWorkspaceRepository } from '../../src/feature/architecture/infrastructure/repositories/workspace-repository-sqlite';
import { SqliteMergeStore } from '../../src/feature/architecture/infrastructure/stores/merge-store-sqlite';
import { SqliteMergePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/merge-publication-writer-sqlite';
import type {
  WorkspaceQuery,
  WorkspaceReadResult,
} from '../../src/feature/architecture/view-contract';
import { createFlaskJsonComparisonSource } from '../fixtures/flask-json-comparison';

const close: (() => void)[] = [];
afterEach(() => {
  for (const dispose of close.splice(0).reverse()) dispose();
});

interface SetupWorkspace {
  readonly repository: SourceCodeRepositoryDescriptor;
  readonly path: string;
  readonly revision: string;
}

/** Starts with an already authorized private workspace and the same durable map shape as ticket #2. */
function setup({ repository, path, revision }: SetupWorkspace) {
  const directory = mkdtempSync(join(tmpdir(), 'narys-merge-publication-'));
  close.push(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, 'narys.sqlite');
  SqliteMigrations.apply(databasePath);
  const resource = SqliteDatabase.open(databasePath);
  close.push(() => resource.close());
  const db = resource.db;
  let now = Date.now();
  const workspaceId = 'merge-test';
  const actorId = 'viewer';
  const sessionId = 'viewer-session';
  const resolvedAt = now;
  db.insert(user).values({ id: actorId, name: 'Viewer', email: 'viewer@example.test' }).run();
  db.insert(session)
    .values({
      id: sessionId,
      userId: actorId,
      token: 'test-token',
      expiresAt: new Date(now + 600_000),
      updatedAt: new Date(now),
    })
    .run();
  db.insert(architectureWorkspace)
    .values({
      id: workspaceId,
      repositoryId: repository.id,
      repositoryOwner: repository.owner,
      repositoryName: repository.name,
      repositoryUrl: repository.url,
      selectedPath: path,
      initialRevision: revision,
      currentRevision: revision,
      configuredBy: actorId,
      createdAt: now,
    })
    .run();
  db.insert(workspaceGrant)
    .values({ workspaceId, userId: actorId, role: 'viewer', createdAt: now })
    .run();
  db.insert(architecturePublication)
    .values({
      workspaceId,
      revision,
      createdAt: now,
      payload: {
        workspaceId,
        repositoryId: repository.id,
        path,
        commit: revision,
        scopes: [{ id: 'root', parentId: null, label: path }],
        elements: [],
        relationships: [],
        observations: [
          {
            id: 'initial-coverage',
            scopeId: 'root',
            title: 'Initial coverage',
            description: 'Stored map at the initial revision.',
            status: 'unconfirmed',
          },
        ],
      },
    })
    .run();
  const store = new SqliteMergeStore(db);
  const access: AccessGrant = {
    workspaceId,
    repositoryId: repository.id,
    sessionId,
    userId: actorId,
    role: 'viewer',
    bootstrapMaintainer: false,
    sessionExpiresAt: now + 600_000,
    repositoryVerifiedAt: resolvedAt,
  };
  const readable = new SqliteWorkspaceReadAdapter(db);
  const read = (query: WorkspaceQuery = { kind: 'summary' }): WorkspaceReadResult => {
    const value = readable.read({ access, query });
    if (value === undefined) throw new Error('Synthetic viewer could not read its workspace.');
    return value;
  };
  const model = vi
    .fn<ConstructorParameters<typeof MergeAnalysisWorker>[0]['model']['proposeIntegration']>()
    .mockResolvedValue({ rationale: null, assertions: [] });
  const worker = (integrationRepository: IntegrationRepository) => {
    const jobs = new MergeAnalysisWorker({
      workspaces: new SqliteWorkspaceRepository(db),
      operations: store,
      publicationWriter: new SqliteMergePublicationWriter(db),
      repository: integrationRepository,
      sourceChecks: new IntegrationSourceChecker(),
      model: { proposeIntegration: model },
      now: () => now,
    });
    return () => jobs.runDueWork({ now, signal: new AbortController().signal, workspaceId });
  };
  return {
    db,
    workspaceId,
    read,
    access,
    readable,
    store,
    worker,
    model,
    now: () => now,
    advance: (delta: number) => {
      now += delta;
    },
  };
}

const motivation =
  'This adds the ability to fully customize the JSON implementation used by a Flask application.';
const syntheticFlaskClaim = 'orjson became the default serializer.';
const branch = 'main';

const flask = createFlaskJsonComparisonSource();

function flaskHistory(fetcher: typeof fetch) {
  const options = { accessToken: () => Promise.resolve('fixture-app-installation-token'), fetcher };
  const git = new GitHubRepositoryReader(options);
  const history = new GitHubIntegrationHistory(options);
  return {
    discover: history.discover.bind(history),
    readIntegrationAt: git.readIntegrationAt.bind(git),
  };
}

function flaskFetch(record = syntheticFlaskClaim): typeof fetch {
  const pins = new Map([
    [flask.before.revision, { side: 'before', files: flask.before.files }],
    [flask.after.revision, { side: 'after', files: flask.after.files }],
  ]);
  const commit = (sha: string) => ({
    sha,
    parents:
      sha === flask.after.revision
        ? [{ sha: flask.before.revision }, { sha: '9'.repeat(40) }]
        : [{ sha: '8'.repeat(40) }],
    commit: {
      message: 'Update JSON customization',
      committer: { date: '2022-07-13T16:55:00Z' },
      tree: { sha: pins.get(sha)?.side },
    },
  });
  const blobs = new Map<string, RepositoryReadFile>();
  for (const { side, files } of pins.values()) {
    files.forEach((file, index) => blobs.set(`${side}-${index}`, file));
  }
  const responseFor = (request: Request): Response => {
    const url = new URL(request.url);
    expect(request.headers.get('authorization')).toBe('Bearer fixture-app-installation-token');
    const endpoint = url.pathname.replace('/repos/pallets/flask', '');
    if (endpoint === '')
      return Response.json({
        full_name: 'pallets/flask',
        default_branch: branch,
        html_url: flask.repository.url,
      });
    if (endpoint === '/commits/main') return Response.json(commit(flask.after.revision));
    if (endpoint === '/commits' && url.searchParams.get('sha') === flask.before.revision)
      return Response.json([commit(flask.before.revision)]);
    if (endpoint === `/commits/${flask.after.revision}/pulls`)
      return Response.json([{ number: 4692 }]);
    if (endpoint === `/commits/${flask.before.revision}/pulls`) return Response.json([]);
    if (endpoint === '/pulls/4692') {
      return Response.json({
        number: 4692,
        merge_commit_sha: flask.after.revision,
        merged: true,
        commits: 1,
        title: 'add JSON provider interface',
        body: `${motivation}\n${record}`,
        // The reported base is deliberately unrelated to the actual immediate before revision.
        base: { ref: branch, repo: { full_name: 'pallets/flask' }, sha: '7'.repeat(40) },
      });
    }
    for (const [sha, { side, files }] of pins) {
      if (endpoint === `/commits/${sha}`) return Response.json(commit(sha));
      if (endpoint === `/git/trees/${side}`)
        return Response.json({
          truncated: false,
          tree: files.map(({ path, content }, index) => ({
            path,
            type: 'blob',
            sha: `${side}-${index}`,
            size: Buffer.byteLength(content),
          })),
        });
    }
    const file = blobs.get(endpoint.replace('/git/blobs/', ''));
    return file === undefined
      ? new Response(null, { status: 404 })
      : Response.json({
          encoding: 'base64',
          content: Buffer.from(file.content).toString('base64'),
          size: Buffer.byteLength(file.content),
        });
  };
  return (input, init) => Promise.resolve(responseFor(new Request(input, init)));
}

function flaskDelivery(kind: 'push' | 'pull_request', id: string): Request {
  const target = {
    installation: { id: 82 },
    repository: { full_name: 'pallets/flask', default_branch: branch },
  };
  const data =
    kind === 'push'
      ? {
          ...target,
          ref: 'refs/heads/main',
          before: flask.before.revision,
          after: flask.after.revision,
          forced: false,
          deleted: false,
        }
      : {
          ...target,
          action: 'closed',
          number: 4692,
          pull_request: {
            merged: true,
            merge_commit_sha: flask.after.revision,
            base: { ref: branch },
          },
        };
  const body = JSON.stringify(data);
  const signature = createHmac('sha256', 'fixture-secret').update(body).digest('hex');
  return new Request('https://narys.example/api/github/webhook', {
    method: 'POST',
    body,
    headers: {
      'x-github-event': kind,
      'x-github-delivery': id,
      'x-hub-signature-256': `sha256=${signature}`,
    },
  });
}

it('publishes pinned Flask responsibility and possible divergence and replays both signed events once', async () => {
  const app = setup({
    repository: flask.repository,
    path: flask.selectedPath,
    revision: flask.before.revision,
  });
  const fetcher = vi.fn(flaskFetch());
  const receiver = new GitHubDeliveryReceiver(
    { installationId: '82', repositoryId: flask.repository.id, workspaceId: app.workspaceId },
    'fixture-secret',
    (event) => app.store.recordDelivery(event, app.now()),
  );
  const run = app.worker(flaskHistory(fetcher));
  app.model.mockResolvedValue({
    rationale: { record: 0, quote: motivation },
    assertions: [
      {
        quotation: { record: 0, quote: syntheticFlaskClaim },
        kind: 'default-serializer',
        side: 'after',
        path: null,
        owner: null,
        callee: null,
        expected: null,
        serializer: 'orjson',
      },
      {
        quotation: { record: 0, quote: 'invented by proposal' },
        kind: 'unconfirmed',
        side: 'after',
        path: null,
        owner: null,
        callee: null,
        expected: null,
        serializer: null,
      },
    ],
  });
  expect(await receiver.receive(flaskDelivery('pull_request', 'pull'))).toBe(202);
  expect(await receiver.receive(flaskDelivery('push', 'push'))).toBe(202);
  expect(app.read().progress?.checking).toBe(true);
  expect(app.db.select().from(githubDelivery).all()).toHaveLength(2);
  expect(fetcher).not.toHaveBeenCalled();

  await run();
  expect(app.read().map.commit).toBe(flask.before.revision);
  await run();
  const current = app.read();
  const [merge] = current.recent ?? [];
  expect(merge).toMatchObject({
    attribution: { kind: 'pull-request', number: 4692 },
    revisions: { before: flask.before.revision, after: flask.after.revision },
  });
  if (merge === undefined) throw new Error('Flask merge should be readable.');
  expect(current.map.commit).toBe(flask.after.revision);
  expect(app.model).toHaveBeenCalledTimes(1);

  const review = app.read({
    kind: 'canvas',
    context: { comparisonId: merge.id, side: 'after' },
    scopeId: 'root',
  });
  expect(review.comparison).toMatchObject({
    responsibilityChanges: [
      {
        before: { owner: 'jsonify()' },
      },
    ],
    rationale: {
      kind: 'recorded',
      summary: motivation,
      url: 'https://github.com/pallets/flask/pull/4692',
    },
    deployment: { kind: 'unconfirmed' },
  });
  expect(review.comparison?.responsibilityChanges[0]?.after.owner).toContain('DefaultJSONProvider');
  expect(JSON.stringify(review)).not.toContain('invented by proposal');
  const wrongSide = app.read({
    kind: 'canvas',
    context: { comparisonId: merge.id, side: 'after', commit: flask.before.revision },
    scopeId: 'root',
  });
  expect(wrongSide.map.status).toBe('unavailable');
  expect(wrongSide.comparison).toBeUndefined();
  const claim = review.map.observations?.find(({ status }) => status === 'possible-divergence');
  if (claim === undefined) throw new Error('Expected the synthetic divergence to be disclosed.');
  const target = { kind: 'change', id: claim.id } as const;
  const context = {
    kind: 'comparison',
    comparisonId: merge.id,
    side: 'after',
    commit: flask.after.revision,
  } as const;
  const divergent = app.read({ kind: 'observation', context, scopeId: 'root', target }).observation;
  expect(divergent).toMatchObject({
    status: 'possible-divergence',
    evidence: {
      revision: flask.after.revision,
      path: 'src/flask/json/provider.py',
    },
  });
  if (divergent === undefined || 'kind' in divergent)
    throw new Error('Expected checked divergence.');
  expect(divergent.evidence?.excerpt).toContain('json.dumps');
  for (const query of [
    {
      kind: 'observation',
      context: { ...context, commit: flask.before.revision },
      scopeId: 'root',
      target,
    },
    {
      kind: 'observation',
      context: { ...context, side: 'before', commit: flask.before.revision },
      scopeId: 'root',
      target,
    },
    { kind: 'observation', context, scopeId: 'outside', target },
    {
      kind: 'observation',
      context: { ...context, comparisonId: 'other-workspace-comparison' },
      scopeId: 'root',
      target,
    },
  ] as const)
    expect(app.read(query).observation).toEqual({ kind: 'unavailable' });

  expect(await receiver.receive(flaskDelivery('push', 'push'))).toBe(202);
  expect(await receiver.receive(flaskDelivery('pull_request', 'pull'))).toBe(202);
  expect((await run()).kind).toBe('idle');
  expect(app.db.select().from(githubDelivery).all()).toHaveLength(2);
  expect(app.read().recent).toHaveLength(1);
  expect(
    app.read({
      kind: 'canvas',
      context: { comparisonId: merge.id, side: 'before' },
      scopeId: 'root',
    }).map.commit,
  ).toBe(flask.before.revision);
});

it('attributes the Narys #5 comparison after GitHub links its merge commit on a later scan', async () => {
  const repository = {
    owner: 'matejpalenik',
    name: 'narys',
    id: 'matejpalenik/narys',
    url: 'https://github.com/matejpalenik/narys',
  };
  const path =
    'apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts';
  const before = '03a86bc08f0f47f14d0761df2368fad945c8606b';
  const after = 'f072516b7548543578fec7687c068dd9914e998c';
  const prHead = '59bcdca60cb4ba84dc13a0a626dcb34f704efa90';
  const title = 'feat(architecture): review source-backed changes after merge';
  const rationale =
    'Engineers can compare the actual branch revisions and inspect the pinned source.';
  const commit = (sha: string, parents: string[]) => ({
    sha,
    parents: parents.map((parent) => ({ sha: parent })),
    commit: { message: title, committer: { date: '2026-11-29T08:17:07Z' } },
  });
  const documents = new Map<string, unknown>([
    ['', { full_name: repository.id, default_branch: branch }],
    ['/commits/main', commit(after, [before, prHead])],
    [`/commits?sha=${before}&per_page=100`, [commit(before, [])]],
    [`/commits/${before}/pulls?per_page=100`, []],
    [`/commits/${after}/pulls?per_page=100`, []],
    [
      '/pulls/5',
      {
        number: 5,
        merged: true,
        merge_commit_sha: after,
        base: { ref: branch, repo: { full_name: repository.id } },
        title,
        body: rationale,
        commits: 8,
      },
    ],
  ]);
  const history = new GitHubIntegrationHistory({
    accessToken: () => Promise.resolve('fixture-app-installation-token'),
    fetcher: (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const endpoint = url.pathname.slice(`/repos/${repository.id}`.length) + url.search;
      if (!documents.has(endpoint)) throw new Error('Unexpected fixture request for ' + endpoint);
      return Promise.resolve(Response.json(documents.get(endpoint)));
    },
  });
  const app = setup({ repository, path, revision: before });
  const run = app.worker({
    discover: history.discover.bind(history),
    readIntegrationAt: ({ revision }) =>
      Promise.resolve([
        {
          path,
          // Reduced source retains the original call and the new merge-analysis path.
          content:
            revision === before
              ? 'async function runWorkspaceWorkerOnce() { return await worker.runDueWork(run); }'
              : `async function runWorkspaceWorkerOnce() {
                   const initial = await worker.runDueWork(run);
                   if (initial.kind === 'processed') return initial;
                   return await merges.runDueWork(run);
                 }`,
        },
      ]),
  });
  app.model.mockImplementation(({ records }) => {
    const record = records.findIndex(({ source }) => source === 'PR #5');
    return Promise.resolve({
      rationale: record === -1 ? null : { record, quote: rationale },
      assertions: [],
    });
  });

  const signal = {
    workspaceId: app.workspaceId,
    repositoryId: repository.id,
    installationId: '1',
    branch,
  };
  app.store.recordDelivery(
    {
      ...signal,
      kind: GitHubSignalKind.mergedPr,
      deliveryId: 'pr-5',
      number: 5,
      mergeCommit: after,
    },
    app.now(),
  );
  app.store.recordDelivery(
    {
      ...signal,
      kind: GitHubSignalKind.branchPush,
      deliveryId: 'push-5',
      revisions: { before, after },
      forced: false,
    },
    app.now(),
  );
  await run();
  await run();
  const initial = app.read();
  const entry = initial.recent?.[0];
  expect(initial).toMatchObject({
    map: { commit: after },
    recent: [{ revisions: { before, after }, attribution: { kind: 'branch' } }],
  });
  if (entry === undefined) throw new Error('Expected the initially unattributed comparison.');
  const context = { comparisonId: entry.id, side: 'after', commit: after } as const;
  const canvas = { kind: 'canvas', context, scopeId: 'root' } as const;
  const claimId = app
    .read(canvas)
    .comparison?.changes.find(({ kind }) => kind === 'added')?.claimId;
  if (claimId === undefined) throw new Error('Expected a checked addition in the comparison.');
  const evidence = {
    kind: 'observation',
    context: { kind: 'comparison', ...context },
    scopeId: 'root',
    target: { kind: 'change', id: claimId },
  } as const;
  const pinnedEvidence = app.read(evidence).observation;
  expect(pinnedEvidence).toMatchObject({
    status: 'supported',
    evidence: { revision: after, path },
  });

  documents.set(`/commits/${after}/pulls?per_page=100`, [{ number: 5 }, { number: 6 }]);
  app.advance(60_001);
  await run();
  expect(app.db.select().from(mergeScan).get()?.attributionCursor).toBe(`${after}/${before}`);
  expect(app.read().recent).toEqual(initial.recent);
  expect(app.model).toHaveBeenCalledTimes(1);

  documents.set(`/commits/${after}/pulls?per_page=100`, [{ number: 5 }]);
  app.advance(60_001);
  await run();
  expect(app.read().recent).toEqual(initial.recent);
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: after },
    recent: [
      {
        id: entry.id,
        revisions: { before, after },
        attribution: { kind: 'pull-request', number: 5 },
      },
    ],
  });
  expect(app.read(canvas).comparison).toMatchObject({
    rationale: {
      kind: 'recorded',
      source: 'PR #5',
      url: `${repository.url}/pull/5`,
      summary: rationale,
    },
  });
  expect(app.read(evidence).observation).toEqual(pinnedEvidence);
  app.advance(60_001);
  await run();
  expect((await run()).kind).toBe('idle');
  expect(app.model).toHaveBeenCalledTimes(2);
  expect(app.db.select().from(githubDelivery).all()).toHaveLength(2);
  expect(app.db.select().from(mergeIntegration).all()).toHaveLength(1);
  expect(app.db.select().from(architecturePublication).all()).toHaveLength(2);
});

it('keeps a default serializer quotation within an uncertain sentence unconfirmed', async () => {
  const app = setup({
    repository: flask.repository,
    path: flask.selectedPath,
    revision: flask.before.revision,
  });
  const fetcher = flaskFetch(`We cannot tell whether ${syntheticFlaskClaim}`);
  const run = app.worker(flaskHistory(fetcher));
  app.model.mockResolvedValue({
    rationale: null,
    assertions: [
      {
        quotation: { record: 0, quote: syntheticFlaskClaim },
        kind: 'default-serializer',
        side: 'after',
        path: null,
        owner: null,
        callee: null,
        expected: null,
        serializer: 'orjson',
      },
    ],
  });
  await run();
  await run();
  const [merge] = app.read().recent ?? [];
  if (merge === undefined) throw new Error('Expected the source-backed Flask comparison.');
  const review = app.read({
    kind: 'canvas',
    context: { comparisonId: merge.id, side: 'after', commit: flask.after.revision },
    scopeId: 'root',
  });
  expect(review.map.observations?.map(({ status }) => status)).not.toContain('possible-divergence');
  expect(review.map.observations?.map(({ status }) => status)).toContain('unconfirmed');
});

const a = 'a'.repeat(40);
const b = 'b'.repeat(40);
const c = 'c'.repeat(40);
const path = 'src/retry.ts';
const owner = 'fixture';
const name = 'payments';
const repo = { owner, name, id: `${owner}/${name}`, url: `https://github.com/${owner}/${name}` };

function syntheticIntegration(before: string, after: string, number: number): TrackedIntegration {
  return {
    revisions: { before, after },
    attribution: {
      kind: 'pull-request',
      number,
      title: `PR ${number}`,
      url: `${repo.url}/pull/${number}`,
    },
    records: [],
    branch,
    committedAt: `2026-01-01T00:00:${String(number - 100).padStart(2, '0')}Z`,
  };
}

interface IntegrationFixture {
  readonly discover: () => IntegrationDiscovery;
  readonly readIntegrationAt: (input: ReadIntegrationAt) => readonly RepositoryReadFile[];
}

function stubbedRepository(fixture: IntegrationFixture): IntegrationRepository {
  return {
    discover: () => Promise.resolve().then(() => fixture.discover()),
    readIntegrationAt: (input) => Promise.resolve().then(() => fixture.readIntegrationAt(input)),
  };
}

it.each([
  {
    kind: 'unconfirmed',
    quote: 'checkout redirects retries through a configurable strategy.',
    checkout: 'strategies[mode]()',
    record: null,
    expectedStatus: 'unconfirmed',
    expectedCall: null,
  },
  {
    kind: 'call',
    quote: 'Documentation for checkout and api.retry.',
    checkout: 'record.event()',
    record: null,
    expectedStatus: 'unconfirmed',
    expectedCall: 'present',
  },
  {
    kind: 'call',
    quote: 'checkout calls api.retry',
    checkout: 'record.event()',
    record: 'We cannot tell whether checkout calls api.retry.',
    expectedStatus: 'unconfirmed',
    expectedCall: 'present',
  },
  {
    kind: 'call',
    quote: 'checkout calls api.retry.',
    checkout: 'record.event()',
    record: null,
    expectedStatus: 'possible-divergence',
    expectedCall: 'present',
  },
  {
    kind: 'call',
    quote: 'checkout does not call api.retry.',
    checkout: 'api.retry()',
    record: null,
    expectedStatus: 'possible-divergence',
    expectedCall: 'absent',
  },
] as const)(
  'checks recorded assertion $quote against its pinned source and original context',
  async ({ kind, quote, checkout, record, expectedStatus, expectedCall }) => {
    const app = setup({ repository: repo, path, revision: a });
    const interval = {
      ...syntheticIntegration(a, b, 128),
      records: [{ text: record ?? quote, source: 'PR #128', url: `${repo.url}/pull/128` }],
    };
    app.model.mockResolvedValue({
      rationale: null,
      assertions: [
        {
          quotation: { record: 0, quote },
          kind,
          side: 'after',
          path,
          owner: 'checkout',
          callee: kind === 'call' ? 'api.retry' : null,
          expected: expectedCall,
          serializer: null,
        },
      ],
    });
    const run = app.worker(
      stubbedRepository({
        discover: () => ({ frontier: b, integrations: [interval] }),
        readIntegrationAt: ({ revision }) => [
          {
            path,
            content: `function checkout() { return ${checkout}; }\nfunction worker() { return ${revision === a ? 'queue.get()' : 'api.retry()'}; }`,
          },
        ],
      }),
    );
    await run();
    await run();
    const [entry] = app.read().recent ?? [];
    if (!entry)
      throw new Error('Expected separate Worker source changes to publish the comparison.');
    const context = {
      kind: 'comparison',
      comparisonId: entry.id,
      side: 'after',
      commit: b,
    } as const;
    const view = app.read({ kind: 'canvas', context, scopeId: 'root' });
    const readClaim = (id: string) =>
      app.read({ kind: 'observation', context, scopeId: 'root', target: { kind: 'change', id } })
        .observation;
    const divergence = view.map.observations?.find(
      ({ status }) => status === 'possible-divergence',
    );
    if (expectedStatus === 'possible-divergence') {
      if (!divergence)
        throw new Error('Expected the explicit call assertion to contradict source.');
      expect(readClaim(divergence.id)).toMatchObject({
        status: expectedStatus,
        evidence: { revision: b, path },
      });
      return;
    }
    expect(divergence).toBeUndefined();
    const element = view.map.elements?.find(({ name }) => name === 'checkout()');
    if (!element) throw new Error('Expected the independently checked Checkout declaration.');
    const uncertainty = view.map.observations?.find(({ status }) => status === 'unconfirmed');
    expect(uncertainty).toMatchObject({ subjectId: element.id });
    if (!uncertainty) throw new Error('Expected a separate unconfirmed observation.');
    expect(
      view.comparison?.affectedBehavior.some(({ claimId }) => claimId === uncertainty.id),
    ).toBe(true);
    expect(readClaim(element.evidenceClaimId)).toMatchObject({
      status: 'supported',
      evidence: { revision: b, path },
    });
    expect(readClaim(uncertainty.id)).toMatchObject({ status: 'unconfirmed', description: quote });
    expect(readClaim(uncertainty.id)).not.toHaveProperty('evidence');
    if (kind === 'unconfirmed') {
      expect(
        view.map.relationships?.some(({ sourceElementId }) => sourceElementId === element.id),
      ).toBe(false);
    }
  },
);

it('keeps an earlier gap while publishing an independent later comparison, then advances after recovery', async () => {
  const app = setup({ repository: repo, path, revision: a });
  let previousUnavailable = true;
  const integrate = [syntheticIntegration(a, b, 128), syntheticIntegration(b, c, 129)];
  const run = app.worker(
    stubbedRepository({
      discover: () => ({ frontier: c, integrations: integrate }),
      readIntegrationAt: ({ revision }) => {
        if (revision === a && previousUnavailable)
          throw new Error('Earlier source read interrupted.');
        const target = revision === a ? 'checkout' : revision === b ? 'queue' : 'api';
        return [{ path, content: `function retry() { return ${target}.retry(); }` }];
      },
    }),
  );
  await run(); // Discover both intervals without moving the current map.
  await run(); // The earlier source read fails.
  expect(app.read()).toMatchObject({
    map: { commit: a },
    progress: { gaps: [{ label: 'PR #128' }] },
  });
  await run(); // The later pair is independently readable.
  const isolated = app.read();
  expect(isolated).toMatchObject({
    map: { commit: a },
    recent: [
      { attribution: { kind: 'pull-request', number: 129 }, revisions: { before: b, after: c } },
    ],
    progress: { gaps: [{ label: 'PR #128' }] },
  });
  expect(app.db.select().from(architecturePublication).all()).toHaveLength(1);
  const later = isolated.recent?.[0];
  if (later === undefined) throw new Error('Later independent comparison should be readable.');
  const aggregate = new SqliteWorkspaceRepository(app.db).load(app.workspaceId)?.aggregate;
  const saved = app.db
    .select()
    .from(mergeIntegration)
    .where(eq(mergeIntegration.id, later.id))
    .get();
  if (
    aggregate === undefined ||
    saved?.afterMap == null ||
    saved.beforeMap === null ||
    saved.comparison === null
  )
    throw new Error('Expected a saved isolated comparison and existing coherent map.');
  const accepted = aggregate.acceptIntegration(later.revisions, {
    before: saved.beforeMap,
    after: saved.afterMap.focused,
    areaAfter: saved.afterMap.area,
    complete: saved.advancesMap,
    changes: saved.comparison.changes,
    responsibilityChanges: saved.comparison.responsibilityChanges,
    affectedBehavior: saved.comparison.affectedBehavior,
  });
  if (accepted === undefined)
    throw new Error('Expected independent comparison to be accepted by the aggregate.');
  expect(aggregate.advanceIntegration(accepted)).toBeUndefined();
  expect(
    app.read({
      kind: 'canvas',
      context: { comparisonId: later.id, side: 'after', commit: c },
      scopeId: 'root',
    }).map.commit,
  ).toBe(c);

  previousUnavailable = false;
  app.advance(30_001);
  await run();
  expect(app.read().map.commit).toBe(b);
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: c },
    recent: [{ attribution: { number: 129 } }, { attribution: { number: 128 } }],
    progress: { gaps: [] },
  });
  expect(
    app.db
      .select()
      .from(architecturePublication)
      .all()
      .map(({ revision }) => revision),
  ).toEqual([a, b, c]);
  expect(
    app.read({
      kind: 'canvas',
      context: { comparisonId: later.id, side: 'before', commit: b },
      scopeId: 'root',
    }).map.commit,
  ).toBe(b);
});

it('rolls back staged merge evidence when the map pointer write fails and does not list standalone behavior', async () => {
  const app = setup({ repository: repo, path, revision: a });
  const run = app.worker(
    stubbedRepository({
      discover: () => ({
        frontier: c,
        integrations: [syntheticIntegration(a, b, 128), syntheticIntegration(b, c, 129)],
      }),
      readIntegrationAt: ({ revision }) => [
        {
          path,
          content: `function retry() { return ${revision === a ? 'queue' : 'api'}.retry(${revision === c ? 3 : 2}); }`,
        },
      ],
    }),
  );
  await run();
  app.db.run(
    sql.raw(
      `CREATE TRIGGER test_merge_abort BEFORE UPDATE OF current_revision ON architecture_workspace WHEN NEW.current_revision = '${b}' BEGIN SELECT RAISE(ABORT, 'interrupted'); END`,
    ),
  );
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: a },
    recent: [],
    progress: { gaps: [{ label: 'PR #128' }] },
  });
  const earlier = app.db
    .select()
    .from(mergeIntegration)
    .where(and(eq(mergeIntegration.workspaceId, app.workspaceId), eq(mergeIntegration.after, b)))
    .get();
  expect(earlier).toMatchObject({
    beforeMap: null,
    afterMap: null,
    comparison: null,
    status: 'retry',
  });
  expect(app.db.select().from(architecturePublication).all()).toHaveLength(1);
  app.db.run(sql.raw('DROP TRIGGER test_merge_abort'));
  await run();
  expect(app.read().recent).toEqual([]);
  app.advance(30_001);
  await run();
  expect(app.read().map.commit).toBe(b);
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: c },
    recent: [{ attribution: { number: 128 } }],
    progress: { gaps: [] },
  });
});

it('keeps a later dependent assertion unconfirmed while publishing its independently checked relation', async () => {
  const app = setup({ repository: repo, path: 'src', revision: a });
  const quotation = 'retry now calls api.retry';
  const later = {
    ...syntheticIntegration(b, c, 129),
    records: [{ text: quotation, source: 'PR #129', url: `${repo.url}/pull/129` }],
  };
  app.model.mockResolvedValue({
    rationale: null,
    assertions: [
      {
        quotation: { record: 0, quote: quotation },
        kind: 'call',
        side: 'after',
        path,
        owner: 'retry',
        callee: 'api.retry',
        expected: 'present',
        serializer: null,
      },
    ],
  });
  const run = app.worker(
    stubbedRepository({
      discover: () => ({ frontier: c, integrations: [syntheticIntegration(a, b, 128), later] }),
      readIntegrationAt: ({ revision }) => {
        if (revision === a) throw new Error('Earlier source could not be read.');
        return [
          {
            path,
            content:
              revision === b ? 'function retry( {' : 'function retry() { return api.retry(); }',
          },
          {
            path: 'src/report.ts',
            content: `function report() { return ${revision === b ? 'total' : 'evidence'}.read(); }`,
          },
        ];
      },
    }),
  );
  await run();
  await run();
  await run();
  const summary = app.read();
  expect(summary.map.commit).toBe(a);
  expect(summary.progress?.gaps.map(({ label }) => label)).toEqual(['PR #128', 'PR #129']);
  const entry = summary.recent?.[0];
  if (entry === undefined) throw new Error('Expected independently checked later comparison.');
  const review = app.read({
    kind: 'canvas',
    context: { comparisonId: entry.id, side: 'after', commit: c },
    scopeId: 'root',
  });
  expect(review.map.elements?.map(({ name }) => name)).toContain('evidence.read');
  expect(review.map.elements?.map(({ name }) => name)).not.toContain('api.retry');
  const retry = review.map.elements?.find(({ name }) => name === 'retry()');
  if (!retry) throw new Error('Expected a source-backed declaration for the unresolved owner.');
  const unconfirmed = review.map.observations?.find(
    ({ status, subjectId }) => status === 'unconfirmed' && subjectId === retry.id,
  );
  if (unconfirmed === undefined)
    throw new Error('Expected the dependent assertion to remain unconfirmed.');
  expect(
    app.read({
      kind: 'observation',
      context: { kind: 'comparison', comparisonId: entry.id, side: 'after', commit: c },
      scopeId: 'root',
      target: { kind: 'change', id: unconfirmed.id },
    }).observation,
  ).toMatchObject({ status: 'unconfirmed', description: quotation });
});

it.each(['pull-request', 'branch'] as const)(
  'shows uncertain branch attribution until an exact partition with an earlier %s replaces it atomically',
  async (earlierKind) => {
    const app = setup({ repository: repo, path, revision: a });
    const coarse: TrackedIntegration = {
      ...syntheticIntegration(a, c, 129),
      attribution: { kind: 'branch', reason: 'Individual PR attribution is unconfirmed.' },
      commits: [b, c],
    };
    const exactEarlier = syntheticIntegration(a, b, 128);
    const earlier =
      earlierKind === 'branch'
        ? {
            ...exactEarlier,
            attribution: {
              kind: 'branch' as const,
              reason: 'Earlier PR attribution is unconfirmed.',
            },
          }
        : exactEarlier;
    let partition = false;
    const run = app.worker(
      stubbedRepository({
        discover: () => ({
          frontier: c,
          integrations: partition ? [earlier, syntheticIntegration(b, c, 129)] : [coarse],
        }),
        readIntegrationAt: ({ revision }) => [
          {
            path,
            content: `function retry() { return ${revision === a ? 'checkout' : revision === b ? 'queue' : 'api'}.retry(); }`,
          },
        ],
      }),
    );
    await run();
    await run();
    const originalEntry = app.read().recent?.[0];
    expect(originalEntry).toMatchObject({
      attribution: { kind: 'branch' },
      revisions: { before: a, after: c },
    });
    if (originalEntry === undefined) throw new Error('Expected an uncertain branch comparison.');

    partition = true;
    app.advance(60_001);
    await run();
    await run();
    expect(app.read().recent?.map(({ id }) => id)).toEqual([originalEntry.id]);
    await run();
    expect(app.read().recent).toMatchObject([
      { attribution: { kind: 'pull-request', number: 129 }, revisions: { before: b, after: c } },
      { attribution: { kind: earlierKind }, revisions: { before: a, after: b } },
    ]);
    expect(app.read().map.commit).toBe(c);
    expect(app.db.select().from(architecturePublication).all()).toHaveLength(2);
    expect(
      app.read({
        kind: 'canvas',
        context: { comparisonId: originalEntry.id, side: 'before', commit: a },
        scopeId: 'root',
      }).comparison?.entry.attribution.kind,
    ).toBe('branch');
  },
);

it('does not use a complete coarse comparison to skip a known unresolved integration', async () => {
  const app = setup({ repository: repo, path, revision: a });
  const coarse: TrackedIntegration = {
    ...syntheticIntegration(a, c, 129),
    attribution: { kind: 'branch', reason: 'Individual PR attribution is unconfirmed.' },
    commits: [b, c],
  };
  let middleUnavailable = true;
  const run = app.worker(
    stubbedRepository({
      discover: () => ({
        frontier: c,
        integrations: [syntheticIntegration(a, b, 128), coarse],
      }),
      readIntegrationAt: ({ revision }) => {
        if (revision === b && middleUnavailable)
          throw new Error('Earlier PR source is unavailable.');
        return [
          {
            path,
            content: `function retry() { return ${revision === a ? 'checkout' : revision === b ? 'queue' : 'api'}.retry(); }`,
          },
        ];
      },
    }),
  );
  await run();
  await run();
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: a },
    progress: { gaps: [{ label: 'PR #128' }] },
    recent: [{ attribution: { kind: 'branch' }, revisions: { before: a, after: c } }],
  });
  middleUnavailable = false;
  app.advance(30_001);
  await run();
  // The gap is resolved, so the independently supported A → C area map can now advance.
  const recovered = app.read();
  expect(recovered.map.commit).toBe(c);
  expect(recovered.progress?.gaps).toEqual([]);
  const earlier = recovered.recent?.find(
    ({ attribution }) => attribution.kind === 'pull-request' && attribution.number === 128,
  );
  if (earlier === undefined) throw new Error('Expected the recovered exact PR comparison.');
  expect(
    app.read({
      kind: 'canvas',
      context: { comparisonId: earlier.id, side: 'after', commit: b },
      scopeId: 'root',
    }).map.commit,
  ).toBe(b);
});

it('preserves a source-supported rename when an isolated comparison catches up to the current map', async () => {
  const app = setup({ repository: repo, path, revision: a });
  let earlierAvailable = false;
  const run = app.worker(
    stubbedRepository({
      discover: () => ({
        frontier: c,
        integrations: [syntheticIntegration(a, b, 128), syntheticIntegration(b, c, 129)],
      }),
      readIntegrationAt: ({ revision }) => {
        if (revision === a && !earlierAvailable)
          throw new Error('Earlier source is temporarily unavailable.');
        const content =
          revision === a
            ? 'function run() { return queue.retry(); }'
            : revision === b
              ? 'function process() { return queue.retry(); }'
              : 'function process() { return api.retry(); }';
        return [{ path, content }];
      },
    }),
  );
  await run();
  await run();
  await run();

  const isolated = app.read();
  expect(isolated.map.commit).toBe(a);
  expect(isolated.progress?.gaps).toHaveLength(1);
  const entry = isolated.recent?.[0];
  if (!entry) throw new Error('Expected the independently checked later comparison.');
  const readPreview = () =>
    app.read({
      kind: 'canvas',
      context: { comparisonId: entry.id, side: 'after', commit: c },
      scopeId: 'root',
    });
  const savedPreview = readPreview();
  const previewClaim = savedPreview.map.observations?.find(
    ({ status }) => status === 'supported',
  )?.id;
  if (!previewClaim) throw new Error('Expected a revision-bound claim in the isolated preview.');
  const readPreviewClaim = () =>
    app.read({
      kind: 'observation',
      context: { kind: 'comparison', comparisonId: entry.id, side: 'after', commit: c },
      scopeId: 'root',
      target: { kind: 'change', id: previewClaim },
    }).observation;
  const evidence = readPreviewClaim();

  earlierAvailable = true;
  app.advance(30_001);
  await run(); // Recover A → B without copying the unaligned preview into the current map.
  const baseline = app.read();
  expect(baseline.map.commit).toBe(b);
  expect(baseline.progress).toMatchObject({ checking: true, gaps: [] });
  const baselineId = baseline.map.elements?.find(({ name }) => name === 'process()')?.id;
  if (!baselineId) throw new Error('Expected the checked rename in the recovered B map.');
  expect(app.model).toHaveBeenCalledTimes(2);

  await run(); // Re-read pinned B and C and recheck area identity against the recovered B map.
  const current = app.read();
  expect(current.map.commit).toBe(c);
  expect(current.map.elements?.find(({ name }) => name === 'process()')?.id).toBe(baselineId);
  expect(readPreview()).toEqual(savedPreview);
  expect(readPreviewClaim()).toEqual(evidence);
  expect(app.model).toHaveBeenCalledTimes(2);
});

it('replaces a provisionally leased coarse interval when its exact partition is discovered first', async () => {
  const app = setup({ repository: repo, path, revision: a });
  const coarse: TrackedIntegration = {
    ...syntheticIntegration(a, c, 129),
    attribution: { kind: 'branch', reason: 'Individual PR attribution is unconfirmed.' },
    commits: [b, c],
  };
  let partition = false;
  const run = app.worker(
    stubbedRepository({
      discover: () => ({
        frontier: c,
        integrations: partition
          ? [syntheticIntegration(a, b, 128), syntheticIntegration(b, c, 129)]
          : [coarse],
      }),
      readIntegrationAt: ({ revision }) => [
        {
          path,
          content: `function retry() { return ${revision === a ? 'checkout' : revision === b ? 'queue' : 'api'}.retry(); }`,
        },
      ],
    }),
  );

  await run(); // The earlier scan has queued the broad comparison but it is still unpublished.
  const revoked = app.store.claimAnalysis(app.workspaceId, app.now());
  if (!revoked) throw new Error('Expected an active coarse lease.');
  partition = true;
  app.advance(60_001);
  await run(); // The next scan partitions and cancels the outstanding coarse job.
  const canceled = app.db
    .select()
    .from(mergeIntegration)
    .where(eq(mergeIntegration.id, revoked.id))
    .get();
  expect(canceled).toMatchObject({ superseded: true, leaseToken: null, comparison: null });
  app.store.failAnalysis(revoked, 'Late worker should be fenced.', app.now());
  expect(
    app.db.select().from(mergeIntegration).where(eq(mergeIntegration.id, revoked.id)).get(),
  ).toEqual(canceled);

  await run();
  expect(app.read().map.commit).toBe(b);
  await run();
  expect(app.read()).toMatchObject({
    map: { commit: c },
    recent: [
      { attribution: { kind: 'pull-request', number: 129 } },
      { attribution: { kind: 'pull-request', number: 128 } },
    ],
    progress: { checking: false, gaps: [] },
  });
  expect(
    app.db
      .select()
      .from(architecturePublication)
      .all()
      .map(({ revision }) => revision),
  ).toEqual([a, b, c]);
});

it.each(['queue.retry()', 'null'])(
  'keeps bookmarked evidence after attributing an interval whose renamed owner previously returned %s',
  async (previousBody) => {
    const app = setup({ repository: repo, path, revision: a });
    let tip = b;
    let attributed = false;
    const earlier = syntheticIntegration(a, b, 128);
    const recordedCall = 'process calls api.retry.';
    const later = {
      ...syntheticIntegration(b, c, 129),
      records: [{ source: 'Commit cccccccc', text: recordedCall, url: `${repo.url}/commit/${c}` }],
    };
    app.model.mockImplementation(({ revisions }) =>
      Promise.resolve({
        rationale: null,
        assertions:
          revisions.after === c && !attributed
            ? [
                {
                  quotation: { record: 0, quote: recordedCall },
                  kind: 'call',
                  side: 'after',
                  path,
                  owner: 'process',
                  callee: 'api.retry',
                  expected: 'present',
                  serializer: null,
                },
              ]
            : [],
      }),
    );
    const run = app.worker(
      stubbedRepository({
        discover: () => ({
          frontier: tip,
          integrations:
            tip === b
              ? [earlier]
              : [
                  {
                    ...later,
                    attribution: attributed
                      ? later.attribution
                      : { kind: 'branch', reason: 'Association pending.' },
                  },
                ],
        }),
        readIntegrationAt: ({ revision }) => [
          {
            path,
            content:
              revision === a
                ? `function run() { return ${previousBody}; }`
                : revision === b
                  ? `function process() { return ${previousBody}; }`
                  : 'function process() { return api.retry(); }',
          },
        ],
      }),
    );

    await run();
    await run();
    const ownerId = app.read().map.elements?.find(({ name }) => name === 'process()')?.id;
    expect(app.read().map.commit).toBe(b);
    expect(ownerId).toBeDefined();

    tip = c;
    app.advance(60_001);
    await run();
    await run();
    const entry = app.read().recent?.find(({ revisions }) => revisions.after === c);
    if (entry === undefined) throw new Error('Expected the original branch comparison.');
    expect(entry.attribution.kind).toBe('branch');
    expect(app.read().map.commit).toBe(c);
    const context = { comparisonId: entry.id, side: 'after', commit: c } as const;
    const view = () => app.read({ kind: 'canvas', context, scopeId: 'root' });
    expect(view().map.elements?.find(({ name }) => name === 'process()')?.id).toBe(ownerId);
    const claimId = view().comparison?.changes.find(({ kind }) => kind === 'added')?.claimId;
    if (claimId === undefined) throw new Error('Expected a supported added call.');
    const recordClaimId = view().map.observations?.find(({ id }) =>
      id.startsWith('record-call-'),
    )?.id;
    if (recordClaimId === undefined) throw new Error('Expected a checked commit assertion.');
    const readEvidence = (id: string) =>
      app.read({
        kind: 'observation',
        context: { kind: 'comparison', ...context },
        scopeId: 'root',
        target: { kind: 'change', id },
      }).observation;
    const originalEvidence = readEvidence(claimId);
    const recordEvidence = readEvidence(recordClaimId);
    expect(originalEvidence).toMatchObject({ status: 'supported', evidence: { revision: c } });
    expect(recordEvidence).toMatchObject({ status: 'supported', evidence: { revision: c } });

    attributed = true;
    app.advance(60_001);
    await run();
    await run();

    expect(view().comparison?.entry.attribution).toMatchObject({
      kind: 'pull-request',
      number: 129,
    });
    expect(view().map.elements?.find(({ name }) => name === 'process()')?.id).toBe(ownerId);
    expect(readEvidence(claimId)).toEqual(originalEvidence);
    expect(readEvidence(recordClaimId)).toEqual(recordEvidence);
  },
);
