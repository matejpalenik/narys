import { generateKeyPairSync } from 'node:crypto';
import { expect, it } from 'vitest';
import OpenAI from 'openai';
import { GitHubAppInstallationToken } from '../../src/feature/architecture/infrastructure/github/github-app-token';
import { ManagedCodexAdapter } from '../../src/feature/architecture/infrastructure/inference/managed-codex-adapter';
import {
  ManagedServiceUnavailable,
  type ManagedStagingCheckpoint,
  type TaskAttempt,
} from '../../src/feature/architecture/application/extraction-ports';

const attempt = {
  attemptId: 'attempt-a',
  submissionKey: 'key-a',
  taskId: 'select-a',
  mode: 'select',
} as TaskAttempt;
const signal = new AbortController().signal;

it('normalizes SDK transport failures and observes HTTP retry delays', async () => {
  const reserve = (fetch: typeof globalThis.fetch) =>
    new ManagedCodexAdapter(
      new OpenAI({ apiKey: 'fixture', maxRetries: 0, fetch }),
      { model: 'gpt-6-luna', spendLimitCents: 25 },
      {
        authorizeSource: () => Promise.reject(new Error('Unexpected authorization')),
        bundle: () => Promise.reject(new Error('Unexpected upload')),
        write: () => Promise.reject(new Error('Unexpected artifact write')),
      },
    ).reserve(attempt, signal);
  await expect(reserve(() => Promise.reject(new Error('Disconnected')))).rejects.toBeInstanceOf(
    ManagedServiceUnavailable,
  );
  await expect(
    reserve(() =>
      Promise.resolve(
        Response.json(
          { error: { message: 'Unavailable' } },
          { status: 503, headers: { 'Retry-After': '37' } },
        ),
      ),
    ),
  ).rejects.toMatchObject({ retryDelayMs: 37000 });
});

it('recovers the recorded root turn without submitting again and reads its artifact only', async () => {
  const requests: string[] = [];
  const sdk = new OpenAI({
    apiKey: 'test',
    maxRetries: 0,
    fetch: (target, options) => {
      const request = new Request(target, options);
      const path = new URL(request.url).pathname;
      requests.push(`${request.method} ${path}`);
      if (path.endsWith('/session-a'))
        return Promise.resolve(
          Response.json({
            environment: { type: 'openai_hosted', network: { access: 'disabled' } },
            metadata: { narys_extraction_attempt: 'attempt-a' },
            spend_control: { limit: 100 },
          }),
        );
      if (path.endsWith('/turns'))
        return Promise.resolve(
          Response.json({
            data: [{ id: 'turn-a', session_id: 'session-a', subagent_id: null }],
            has_more: false,
          }),
        );
      if (path.endsWith('/turn-a'))
        return Promise.resolve(
          Response.json({
            id: 'turn-a',
            status: 'completed',
            session_id: 'session-a',
            subagent_id: null,
          }),
        );
      if (path.endsWith('/artifacts'))
        return Promise.resolve(
          Response.json({
            data: [
              { id: 'wrong', path: '/workspace/outputs/selection.json', turn_id: 'another-turn' },
              {
                id: 'wrong-path',
                path: '/workspace/outputs/fragment-wrong.json',
                turn_id: 'turn-a',
              },
              { id: 'right', path: '/workspace/outputs/selection.json', turn_id: 'turn-a' },
            ],
            has_more: false,
          }),
        );
      if (path.endsWith('/right/content')) return Promise.resolve(new Response('{"kept":true}'));
      throw new Error('Unexpected request');
    },
  });
  const adapter = new ManagedCodexAdapter(
    sdk,
    { model: 'gpt-6-luna', spendLimitCents: 100 },
    {
      authorizeSource: () => {
        throw new Error('A recovered turn must not submit again');
      },
      bundle: () => {
        throw new Error('Recovered work must not restage source');
      },
      write: (bytes) => {
        expect(Buffer.from(bytes).toString()).toBe('{"kept":true}');
        return Promise.resolve('a'.repeat(64) as never);
      },
    },
  );
  const turn = await adapter.start({ attempt, sessionId: 'session-a', signal });
  expect(turn).toEqual({
    sessionId: 'session-a',
    turnId: 'turn-a',
    artifactPath: '/workspace/outputs/selection.json',
  });
  if (!turn) throw new Error('Expected the reserved root turn.');
  expect(await adapter.observe(turn, signal)).toEqual({
    kind: 'completed',
    artifact: 'a'.repeat(64),
  });
  expect(requests.every((request) => request.startsWith('GET '))).toBe(true);
});

it.each([
  {
    label: 'a same-named repository under another owner',
    body: { repositories: [{ full_name: 'other-owner/project' }] },
    status: 201,
    allowsUpload: false,
  },
  { label: 'an unspecified repository scope', body: {}, status: 201, allowsUpload: false },
  {
    label: 'a broader repository scope',
    body: { repositories: [{ full_name: 'example/project' }, { full_name: 'example/other' }] },
    status: 201,
    allowsUpload: false,
  },
  {
    label: 'metadata-only access',
    body: { repositories: [{ full_name: 'example/project' }], permissions: { metadata: 'read' } },
    status: 201,
    allowsUpload: false,
  },
  {
    label: 'an expired token for the exact repository',
    body: {
      repositories: [{ full_name: 'example/project' }],
      expires_at: '2026-12-01T00:00:00.000Z',
    },
    status: 201,
    allowsUpload: false,
  },
  { label: 'revoked access', body: {}, status: 404, allowsUpload: false },
  {
    label: 'the exact assigned repository',
    body: { repositories: [{ full_name: 'Example/Project' }] },
    status: 201,
    allowsUpload: true,
  },
])(
  'checks fresh GitHub authorization before sending source with $label',
  async ({ body, status, allowsUpload }) => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const trusted = '/workspace/capabilities/skills/extract/SKILL.md';
    const metadata = '/workspace/inputs/request.json';
    const source = '/workspace/inputs/source/entry.ts';
    const uploaded: string[] = [];
    let submissions = 0;
    let authorizationChecks = 0;
    const installation = new GitHubAppInstallationToken({
      appId: '1',
      installationId: '2',
      repositoryId: 'example/project',
      privateKey,
      now: () => Date.UTC(2026, 11, 2),
      fetcher: async (_, options) => {
        expect(uploaded[0]).toBe(trusted);
        expect(await new Request('https://api.github.com', options).json()).toEqual({
          repositories: ['project'],
        });
        authorizationChecks++;
        return Response.json(
          {
            token: 'fixture-only',
            expires_at: '2027-01-01T00:00:00.000Z',
            permissions: { contents: 'read' },
            ...body,
          },
          { status },
        );
      },
    });
    const sdk = new OpenAI({
      apiKey: 'fixture',
      maxRetries: 0,
      fetch: async (target, options) => {
        const request = new Request(target, options);
        const path = new URL(request.url).pathname;
        if (path.endsWith('/session-a'))
          return Response.json({
            environment: { id: 'env-a', type: 'openai_hosted', network: { access: 'disabled' } },
            spend_control: { limit: 25 },
            metadata: { narys_extraction_attempt: 'attempt-a' },
          });
        if (path.endsWith('/turns'))
          return Response.json({
            data: submissions ? [{ id: 'turn-a', session_id: 'session-a', subagent_id: null }] : [],
            has_more: false,
          });
        if (path.endsWith('/files')) {
          const file = (await request.json()) as { readonly path: string; readonly data: string };
          uploaded.push(file.path);
          return Response.json({
            path: file.path,
            size_bytes: Buffer.from(file.data, 'base64').length,
          });
        }
        if (path.endsWith('/events')) {
          submissions++;
          return Response.json({});
        }
        throw new Error('Unexpected root submission');
      },
    });
    const adapter = new ManagedCodexAdapter(
      sdk,
      { model: 'gpt-6-luna', spendLimitCents: 25 },
      {
        bundle: () =>
          Promise.resolve(
            new Map([
              [trusted, Buffer.from('Trusted instructions')],
              [metadata, Buffer.from('Pinned repository metadata')],
              [source, Buffer.from('export const entry = 1;')],
            ]),
          ),
        authorizeSource: async (_, signal) => {
          await installation.refresh(signal);
        },
        write: () => {
          throw new Error('Unexpected artifact write');
        },
      },
    );
    let staging: ManagedStagingCheckpoint | undefined;
    const result = adapter.start({
      attempt,
      sessionId: 'session-a',
      signal,
      rememberStaging: (value) => {
        staging = value;
      },
    });
    if (allowsUpload) {
      await expect(result).resolves.toBeUndefined();
      expect(submissions).toBe(0);
      await expect(
        adapter.start({ attempt, sessionId: 'session-a', signal, staging: staging ?? null }),
      ).resolves.toMatchObject({ turnId: 'turn-a' });
      expect(uploaded[0]).toBe(trusted);
      expect(uploaded.slice(1).sort()).toEqual([metadata, source]);
      expect(submissions).toBe(1);
      expect(authorizationChecks).toBe(2);
    } else {
      await expect(result).rejects.toThrow('GitHub App token');
      expect(uploaded).toEqual([trusted]);
      expect(submissions).toBe(0);
      expect(authorizationChecks).toBe(1);
    }
  },
);

it('honors the longest retry delay in a concurrent upload batch', async () => {
  const confirmed = '/workspace/inputs/registry/confirmed';
  const checkpoints: ManagedStagingCheckpoint[] = [];
  const sdk = new OpenAI({
    apiKey: 'fixture',
    maxRetries: 0,
    fetch: async (target, options) => {
      const request = new Request(target, options);
      const path = new URL(request.url).pathname;
      if (path.endsWith('/session-a'))
        return Response.json({
          environment: { id: 'env-a', type: 'openai_hosted', network: { access: 'disabled' } },
          spend_control: { limit: 25 },
          metadata: { narys_extraction_attempt: 'attempt-a' },
        });
      if (path.endsWith('/turns')) return Response.json({ data: [], has_more: false });
      if (path.endsWith('/files')) {
        const file = (await request.json()) as { readonly path: string };
        if (file.path === confirmed) return Response.json({ path: confirmed, size_bytes: 1 });
        return file.path.endsWith('/first')
          ? Response.json({ error: { code: 'transient' } }, { status: 503 })
          : Response.json(
              { error: { code: 'rate_limit_exceeded' } },
              {
                status: 429,
                headers: { 'Retry-After': '60' },
              },
            );
      }
      throw new Error('Unexpected root submission');
    },
  });
  const adapter = new ManagedCodexAdapter(
    sdk,
    { model: 'gpt-6-luna', spendLimitCents: 25 },
    {
      bundle: () =>
        Promise.resolve(
          new Map([
            ['/workspace/inputs/registry/first', Buffer.from('Trusted instructions')],
            ['/workspace/inputs/registry/second', Buffer.from('Trusted schema')],
            [confirmed, Buffer.from('x')],
          ]),
        ),
      authorizeSource: () => Promise.reject(new Error('Unexpected source upload')),
      write: () => Promise.reject(new Error('Unexpected artifact write')),
    },
  );
  await expect(
    adapter.start({
      attempt,
      sessionId: 'session-a',
      signal,
      rememberStaging: (value) => checkpoints.push(value),
    }),
  ).rejects.toMatchObject({
    retryDelayMs: 60_000,
  });
  expect(checkpoints).toEqual([{ environmentId: 'env-a', uploadedPaths: [confirmed] }]);
});

it('ends staging when a file conflict belongs to a failed hosted container', async () => {
  let uploaded = 0;
  const sdk = new OpenAI({
    apiKey: 'fixture',
    maxRetries: 0,
    fetch: (target) => {
      const path = new URL(target instanceof Request ? target.url : target.toString()).pathname;
      if (path.endsWith('/session-a'))
        return Promise.resolve(
          Response.json({
            status: 'idle',
            environment: { id: 'env-a', type: 'openai_hosted', network: { access: 'disabled' } },
            spend_control: { limit: 25 },
            metadata: { narys_extraction_attempt: 'attempt-a' },
          }),
        );
      if (path.endsWith('/turns'))
        return Promise.resolve(Response.json({ data: [], has_more: false }));
      if (path.endsWith('/files')) {
        uploaded++;
        return Promise.resolve(
          Response.json({ error: { message: 'Container disconnected' } }, { status: 409 }),
        );
      }
      if (path.endsWith('/env-a')) return Promise.resolve(Response.json({ status: 'failed' }));
      throw new Error('Unexpected request.');
    },
  });
  const adapter = new ManagedCodexAdapter(
    sdk,
    { model: 'gpt-6-luna', spendLimitCents: 25 },
    {
      bundle: () =>
        Promise.resolve(new Map([['/workspace/inputs/source/entry.ts', Buffer.from('export {}')]])),
      authorizeSource: () => Promise.resolve(),
      write: () => Promise.reject(new Error('Unexpected artifact write')),
    },
  );
  await expect(adapter.start({ attempt, sessionId: 'session-a', signal })).rejects.toMatchObject({
    reasonCode: 'managed-container-failed',
    retryable: true,
  });
  expect(uploaded).toBe(1);
});

it('distinguishes an organization usage block from a retryable turn failure', async () => {
  const sdk = new OpenAI({
    apiKey: 'fixture',
    maxRetries: 0,
    fetch: () =>
      Promise.resolve(
        Response.json({
          id: 'turn-a',
          status: 'failed',
          session_id: 'session-a',
          subagent_id: null,
          error: { code: 'usage_limit_exceeded' },
        }),
      ),
  });
  const unexpected = () => Promise.reject(new Error('Unexpected managed write.'));
  const adapter = new ManagedCodexAdapter(
    sdk,
    { model: 'gpt-6-luna', spendLimitCents: 25 },
    {
      bundle: unexpected,
      authorizeSource: unexpected,
      write: unexpected,
    },
  );
  await expect(
    adapter.observe(
      {
        sessionId: 'session-a',
        turnId: 'turn-a',
        artifactPath: '/workspace/outputs/selection.json',
      },
      signal,
    ),
  ).resolves.toMatchObject({
    kind: 'failed',
    retryable: false,
    reasonCode: 'managed-usage-blocked',
  });
});

it('does not send an expired submission key when no receipt can be recovered', async () => {
  let submissions = 0;
  const sdk = new OpenAI({
    apiKey: 'fixture',
    maxRetries: 0,
    fetch: (target, options) => {
      const request = new Request(target, options);
      if (request.method !== 'GET') submissions++;
      const path = new URL(request.url).pathname;
      if (path.endsWith('/session-a'))
        return Promise.resolve(
          Response.json({
            status: 'idle',
            environment: { id: 'env-a', type: 'openai_hosted', network: { access: 'disabled' } },
            spend_control: { limit: 25 },
            metadata: { narys_extraction_attempt: 'attempt-a' },
          }),
        );
      if (path.endsWith('/turns'))
        return Promise.resolve(Response.json({ data: [], has_more: false }));
      throw new Error('Unexpected request.');
    },
  });
  const unexpected = () => Promise.reject(new Error('Unexpected managed write.'));
  const adapter = new ManagedCodexAdapter(
    sdk,
    { model: 'gpt-6-luna', spendLimitCents: 25 },
    {
      bundle: unexpected,
      authorizeSource: unexpected,
      write: unexpected,
    },
  );
  await expect(
    adapter.start({
      attempt,
      sessionId: 'session-a',
      signal,
      submissionStartedAt: Date.now() - 86_400_001,
    }),
  ).rejects.toMatchObject({ reasonCode: 'managed-submission-uncertain', retryable: false });
  expect(submissions).toBe(0);
});

it('resumes 143 staged inputs across worker calls and starts one turn after every file is confirmed', async () => {
  const uploaded = new Set<string>();
  let submissions = 0;
  let staging: ManagedStagingCheckpoint | null = null;
  const sdk = new OpenAI({
    apiKey: 'fixture',
    maxRetries: 0,
    fetch: async (target, options) => {
      const request = new Request(target, options);
      const path = new URL(request.url).pathname;
      if (path.endsWith('/session-a'))
        return Response.json({
          environment: { id: 'env-a', type: 'openai_hosted', network: { access: 'disabled' } },
          spend_control: { limit: 25 },
          metadata: { narys_extraction_attempt: 'attempt-a' },
        });
      if (path.endsWith('/turns'))
        return Response.json({
          data: submissions ? [{ id: 'turn-a', session_id: 'session-a', subagent_id: null }] : [],
          has_more: false,
        });
      if (path.endsWith('/files')) {
        const file = (await request.json()) as { readonly path: string };
        expect(uploaded.has(file.path)).toBe(false);
        uploaded.add(file.path);
        return Response.json({ path: file.path, size_bytes: 1 });
      }
      if (path.endsWith('/events')) {
        expect(uploaded.size).toBe(143);
        expect(request.headers.get('idempotency-key')).toBe(attempt.submissionKey);
        submissions++;
        return Response.json({});
      }
      throw new Error('Unexpected request');
    },
  });
  const files = new Map(
    Array.from({ length: 143 }, (_, index) => [
      `/workspace/inputs/${index < 66 ? 'registry' : 'source'}/file-${index}`,
      Buffer.from('x'),
    ]),
  );
  for (let tick = 0; tick < 8; tick++) {
    const adapter = new ManagedCodexAdapter(
      sdk,
      { model: 'gpt-6-luna', spendLimitCents: 25 },
      {
        bundle: () => Promise.resolve(files),
        authorizeSource: () => Promise.resolve(),
        write: () => Promise.reject(new Error('Unexpected artifact write')),
      },
    );
    const before = uploaded.size;
    const submissionsBefore = submissions;
    await adapter.start({
      attempt,
      sessionId: 'session-a',
      signal,
      staging,
      rememberStaging: (checkpoint) => {
        staging = checkpoint;
      },
    });
    expect(uploaded.size - before).toBeLessThanOrEqual(24);
    if (before < files.size) expect(submissions).toBe(submissionsBefore);
  }
  expect(uploaded.size).toBe(143);
  expect(submissions).toBe(1);
});
