import OpenAI from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { ManagedSirSession } from '../../src/feature/semantic-model/infrastructure/inference/managed-sir-session';

const state = {
  id: 'sess_test',
  status: 'idle',
  agent: { model: 'codex-test', multi_agent: { enabled: false } },
  environment: { id: 'env_test', type: 'openai_hosted', network: { access: 'disabled' } },
  spend_control: { limit: 100, consumed: null },
  vault_ids: [],
};
const page = (data: unknown[]) => ({ object: 'list', data, has_more: false });

describe('repository-wide managed Codex transport', () => {
  it('stages all scoped inputs once, reuses the session and retrieves its completed artifacts', async () => {
    let active: Record<string, unknown> | undefined;
    let submission: Record<string, unknown> | undefined;
    let uploadedFile: File | undefined;
    let listing = page([
      {
        id: 'ontology',
        environment_id: 'env_test',
        session_id: state.id,
        turn_id: 'turn_test',
        size_bytes: 2,
        path: '/workspace/outputs/ontology-selection.json',
      },
      {
        id: 'coverage',
        environment_id: 'env_test',
        session_id: state.id,
        turn_id: 'turn_test',
        size_bytes: 2,
        path: '/workspace/outputs/coverage-report.json',
      },
      {
        id: 'facts',
        environment_id: 'env_test',
        session_id: state.id,
        turn_id: 'turn_test',
        size_bytes: 300_000,
        path: '/workspace/outputs/fact-proposals/roles.json',
      },
    ]);
    const fetcher = vi.fn(async (request: RequestInfo | URL, options?: RequestInit) => {
      const req = new Request(request, options);
      const { pathname } = new URL(req.url);
      if (pathname === '/v1/files') {
        const form = await req.formData();
        const file = form.get('file');
        if (!(file instanceof File)) throw Error('Expected the authorized source bundle');
        uploadedFile = file;
        return Response.json({ id: 'file_repo', bytes: file.size });
      }
      if (pathname === '/v1/agents/sessions' && req.method === 'POST') {
        submission = (await req.json()) as Record<string, unknown>;
        active = { ...state, metadata: submission.metadata };
        return Response.json(active);
      }
      if (pathname === '/v1/agents/sessions') return Response.json(page(active ? [active] : []));
      if (pathname.endsWith('/turns'))
        return Response.json(
          page([
            {
              id: 'turn_test',
              session_id: state.id,
              subagent_id: null,
              status: 'completed',
              usage: null,
            },
          ]),
        );
      if (pathname.endsWith('/artifacts')) return Response.json(listing);
      if (pathname.endsWith('/facts/content')) return new Response(' '.repeat(300_000));
      if (pathname.endsWith('/content')) return new Response('{}');
      if (pathname.endsWith(state.id)) return Response.json(active);
      throw new Error(`Unexpected request ${pathname}`);
    });
    const api = new OpenAI({ apiKey: 'offline-test', fetch: fetcher });
    const adapter = new ManagedSirSession(api, { model: 'codex-test', spendLimitCents: 100 });
    const authorize = vi.fn(() => Promise.resolve());
    const start = {
      runId: 'repository-run',
      taskIds: ['roles'],
      files: new Map([
        ['inputs/run.json', Buffer.from('{}')],
        ['source/src/large.ts', Buffer.from('x'.repeat(501_234))],
      ]),
      authorize,
    };
    const signal = new AbortController().signal;
    const accepted = await adapter.start(start, signal);
    expect(await adapter.start(start, signal)).toEqual(accepted);
    expect(uploadedFile?.size).toBeGreaterThan(501_234);
    expect(submission).toMatchObject({
      environment: {
        type: 'openai_hosted',
        network: { access: 'disabled' },
        files: [{ type: 'file_id', file_id: 'file_repo' }],
      },
      agent: { model: 'codex-test', multi_agent: { enabled: false } },
    });
    expect(
      fetcher.mock.calls.filter(
        ([url, opts]) => (opts?.method ?? (url instanceof Request ? url.method : 'GET')) === 'POST',
      ),
    ).toHaveLength(2);
    const outcome = await adapter.observe(accepted, authorize, signal);
    expect(outcome.kind).toBe('completed');
    if (outcome.kind !== 'completed') throw new Error('Expected completed artifacts');
    expect(outcome.artifacts.get('fact-proposals/roles.json')?.byteLength).toBe(300_000);
    listing = page([...listing.data, listing.data[2]]);
    await expect(adapter.observe(accepted, authorize, signal)).rejects.toThrow(/duplicate/i);
    if (active === undefined) throw new Error('Expected the submitted session');
    active = { ...active, status: 'budget_reached' };
    const calls = fetcher.mock.calls.length;
    await expect(adapter.observe(accepted, authorize, signal)).resolves.toEqual({
      kind: 'unavailable',
      reason: 'session-budget-reached',
    });
    expect(fetcher.mock.calls.slice(calls)).toHaveLength(1);
  });
});
