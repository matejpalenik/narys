import { expect, it } from 'vitest';
import OpenAI from 'openai';
import { ManagedCodexAdapter } from '../../src/feature/architecture/infrastructure/inference/managed-codex-adapter';
import type { TaskAttempt } from '../../src/feature/architecture/application/extraction-ports';

const attempt = {
  attemptId: 'attempt-a',
  submissionKey: 'key-a',
  taskId: 'select-a',
  mode: 'select',
} as TaskAttempt;
const signal = new AbortController().signal;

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
