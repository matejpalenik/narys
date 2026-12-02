import { expect, it } from 'vitest';
import OpenAI from 'openai';
import { ManagedCodexAdapter } from '../../src/feature/architecture/infrastructure/inference/managed-codex-adapter';
import {
  ManagedServiceUnavailable,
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

it('rechecks access after trusted assets and before any repository upload', async () => {
  let allowed = true;
  const uploaded: string[] = [];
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
        const file = (await request.json()) as { readonly path: string; readonly data: string };
        uploaded.push(file.path);
        allowed = false;
        return Response.json({
          path: file.path,
          size_bytes: Buffer.from(file.data, 'base64').length,
        });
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
            [
              '/workspace/capabilities/skills/extract/SKILL.md',
              Buffer.from('Trusted instructions'),
            ],
            ['/workspace/inputs/request.json', Buffer.from('Pinned repository metadata')],
            ['/workspace/inputs/source/entry.ts', Buffer.from('export const entry = 1;')],
          ]),
        ),
      authorizeSource: () =>
        allowed ? Promise.resolve() : Promise.reject(new Error('Access revoked')),
      write: () => {
        throw new Error('Unexpected artifact write');
      },
    },
  );
  await expect(adapter.start({ attempt, sessionId: 'session-a', signal })).rejects.toThrow(
    'Access revoked',
  );
  expect(uploaded).toEqual(['/workspace/capabilities/skills/extract/SKILL.md']);
});

it('honors the longest retry delay in a concurrent upload batch', async () => {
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
          ]),
        ),
      authorizeSource: () => Promise.reject(new Error('Unexpected source upload')),
      write: () => Promise.reject(new Error('Unexpected artifact write')),
    },
  );
  await expect(adapter.start({ attempt, sessionId: 'session-a', signal })).rejects.toMatchObject({
    retryDelayMs: 60_000,
  });
});
