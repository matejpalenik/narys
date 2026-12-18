import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { ProjectionWire } from '@narys/projection/wire';
import { SirReadEndpoint } from '../../src/feature/semantic-model/api/sir-read-endpoint';

const mocks = { services: vi.fn() };
const endpoint = new SirReadEndpoint({ forRequest: mocks.services });

const workspaceId = 'repository-map';
const repositoryId = 'sample/revision-source';
const grant = {
  workspaceId,
  repositoryId,
  sessionId: 'original-session',
  userId: 'original-user',
  role: 'viewer',
};
const result = { protected: true };
const readOverview = vi.fn().mockResolvedValue(result);

beforeEach(() => {
  readOverview.mockClear();
  const signedIn = {
    workspaceId,
    repositoryId,
    targetSaved: true,
    session: { sessionId: grant.sessionId },
    access: { authorize: () => Promise.resolve({ kind: 'allow', grant }) },
    canonicalReads: {
      scopedStructureEnabled: true,
      comparisons: () => Promise.resolve(result),
      overview: readOverview,
    },
    files: () => Promise.resolve(result),
    publication: {
      authorize: () =>
        Promise.resolve({ kind: 'public', generation: 1, validUntil: Date.now() + 60_000 }),
    },
  };
  mocks.services
    .mockReset()
    .mockResolvedValueOnce(signedIn)
    .mockResolvedValue({ ...signedIn, session: undefined });
});

it.each([
  ['legacy comparisons', 'comparison', endpoint.comparisons.bind(endpoint)],
  ['unpinned Files', 'files', endpoint.files.bind(endpoint)],
] as const)(
  'withholds %s if the original signed-in session has expired during the read',
  async (_title, path, read) => {
    const request = new Request(`https://narys.example/api/workspaces/${workspaceId}/${path}`);
    const response = await read(request, workspaceId);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'unavailable' });
  },
);

const legacyScene = new ProjectionWire().scene(
  JSON.parse(
    readFileSync(
      new URL(
        import.meta.resolve('@narys/projection/fixtures/contract/service-capabilities.scene.json'),
      ),
      'utf8',
    ),
  ),
);
const wire = new ScopedProjectionWire();
const projection = wire.request({
  ...legacyScene.request,
  schemaVersion: pins.version,
  scope: {
    ...legacyScene.request.scope,
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
});
const binding = {
  schemaVersion: pins.version,
  scopeId: legacyScene.scopeId,
  resultId: 'result:' + '3'.repeat(64),
  resultHandle: 'private-test-binding.signature',
  expiresAt: 1_800_000_000_000,
} as const;
const initialResult = wire.result({
  ...binding,
  kind: 'exact',
  view: { ...legacyScene, request: projection, schemaVersion: pins.version },
});
const limitedResult = wire.result({
  ...binding,
  kind: 'limited',
  request: projection,
  entries: [],
  extent: 'unmeasured',
  reason: 'reader-limit',
});

it('treats a disconnected inspector request body as a cancelled scoped read', async () => {
  const cancellation = new AbortController();
  const body = new ReadableStream<Uint8Array>(
    {
      pull(stream) {
        stream.error(new Error('The peer closed the request stream'));
        cancellation.abort();
      },
    },
    { highWaterMark: 0 },
  );
  const options = { method: 'POST', body, signal: cancellation.signal, duplex: 'half' };
  const request = new Request(
    `https://narys.example/api/workspaces/${workspaceId}/inspector`,
    options,
  );
  const response = await endpoint.inspect(request, workspaceId);
  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toEqual({ error: 'reader-cancelled' });
});

it('logs the initial scoped result and marks a successful limited response as limited', async () => {
  mocks.services.mockReset().mockResolvedValue({
    workspaceId,
    repositoryId,
    targetSaved: true,
    session: { sessionId: grant.sessionId },
    access: { authorize: () => Promise.resolve({ kind: 'allow', grant }) },
    canonicalReads: {
      scopedStructureEnabled: true,
      initial: () => Promise.resolve(initialResult),
      projectScoped: () => Promise.resolve(limitedResult),
    },
  });
  const logs = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const url = `https://narys.example/api/workspaces/${workspaceId}/projection`;
  const untrustedId = 'unsafe-supplied-request-id';
  try {
    const opened = await endpoint.initial(
      new Request(`${url}?projectionVersion=${pins.version}`, {
        headers: { 'x-request-id': untrustedId },
      }),
      workspaceId,
    );
    const limited = await endpoint.project(
      new Request(url, { method: 'POST', body: JSON.stringify(projection) }),
      workspaceId,
    );
    await expect(opened.json()).resolves.toEqual(initialResult);
    await expect(limited.json()).resolves.toEqual(limitedResult);
    const events = logs.mock.calls.flatMap(([entry]) =>
      typeof entry === 'string' && entry.startsWith('{"event":"scoped-structure-read"')
        ? [entry]
        : [],
    );
    expect(events).toHaveLength(2);
    const [openedEvent, limitedEvent] = events.map((entry): unknown => JSON.parse(entry));
    const requestId: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/u);
    const duration: unknown = expect.any(Number);
    expect(openedEvent).toMatchObject({
      route: 'initial',
      status: 200,
      outcome: 'exact',
      lens: projection.scope.lens,
      perspective: projection.scope.perspective,
      policyVersion: pins.version,
      requestId,
      timingsMs: { authorization: duration, serialization: duration },
    });
    expect(limitedEvent).toMatchObject({
      route: 'projection',
      status: 200,
      outcome: 'limited',
      fallback: 'reader-limit',
      timingsMs: { validation: duration },
    });
    expect(events.join('')).not.toContain(untrustedId);
    expect(events.join('')).not.toContain(binding.resultHandle);
    expect(events.join('')).not.toContain(projection.scope.snapshotId);
    expect(events.join('')).not.toContain(repositoryId);
  } finally {
    logs.mockRestore();
  }
});

it('logs bounded diagnostics when an unexpected scoped error still propagates', async () => {
  const error = new Error('confidential-credential-from-an-upstream-error');
  mocks.services.mockReset().mockResolvedValue({
    workspaceId,
    repositoryId,
    targetSaved: true,
    session: { sessionId: grant.sessionId },
    access: { authorize: () => Promise.resolve({ kind: 'allow', grant }) },
    canonicalReads: {
      scopedStructureEnabled: true,
      architectureComparison: () => Promise.reject(error),
    },
  });
  const logs = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await expect(
      endpoint.comparisons(
        new Request(
          `https://narys.example/api/workspaces/${workspaceId}/comparison?format=architecture`,
        ),
        workspaceId,
      ),
    ).rejects.toBe(error);
    const line = logs.mock.calls.find(
      ([entry]) =>
        typeof entry === 'string' && entry.startsWith('{"event":"scoped-structure-read"'),
    )?.[0];
    if (typeof line !== 'string') throw new Error('Expected the structured scoped failure event.');
    expect(JSON.parse(line)).toMatchObject({
      route: 'comparison',
      status: 500,
      outcome: 'failed',
      failure: 'internal-error',
    });
    expect(line).not.toContain(error.message);
  } finally {
    logs.mockRestore();
  }
});

it('rejects an overview after its signed-in grant changes, even if public reads are available', async () => {
  const response = await endpoint.overview(
    new Request('https://narys.test/overview?scope=overview'),
    workspaceId,
  );
  expect(readOverview).toHaveBeenCalledOnce();
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'unavailable' });
});

it.each([
  'scope=modules',
  'scope=overview&cursor=foo',
  'scope=overview&scope=modules',
  'scope=structure&snapshotId=x',
  'scope=overview&anchorId=x',
  'scope=overview&limit=10000',
])('rejects an invalid or unpinned overview request %s', async (query) => {
  expect(
    (await endpoint.overview(new Request('https://narys.test/overview?' + query), workspaceId))
      .status,
  ).toBe(400);
});

it.each([
  ['queued', 202],
  ['failed', 409],
] as const)('reports %s only for the signed-in initial overview', async (state, status) => {
  const initialStatus = vi.fn().mockResolvedValue(state);
  const overview = vi.fn().mockResolvedValue(undefined);
  const service = {
    workspaceId,
    repositoryId,
    targetSaved: true,
    session: { sessionId: grant.sessionId },
    access: { authorize: () => Promise.resolve({ kind: 'allow', grant }) },
    canonicalReads: { scopedStructureEnabled: true, overview, initialStatus },
  };
  mocks.services.mockReset().mockResolvedValue(service);
  const url = 'https://narys.test/overview?scope=overview';
  const response = await endpoint.overview(new Request(url), workspaceId);
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const pin = url + '&snapshotId=urn:narys:sir:snapshot:' + 'a'.repeat(64);
  expect((await endpoint.overview(new Request(pin), workspaceId)).status).toBe(404);
  mocks.services.mockResolvedValue({ ...service, session: undefined });
  expect((await endpoint.overview(new Request(url), workspaceId)).status).toBe(404);
  expect(initialStatus).toHaveBeenCalledOnce();
  expect(overview).toHaveBeenCalledTimes(2);
});
