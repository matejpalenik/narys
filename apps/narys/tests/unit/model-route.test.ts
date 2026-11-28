import { describe, expect, it, vi } from 'vitest';
import {
  TanStackAiAdapter,
  type TanStackAiRoute,
} from '../../src/feature/architecture/infrastructure/inference/tanstack-ai-adapter';

const source = {
  path: 'src/example.py',
  revision: 'a'.repeat(40),
  files: [{ path: 'src/example.py', content: 'def jsonify(value):\n    return dumps(value)\n' }],
  signal: new AbortController().signal,
};

describe('direct model inference route', () => {
  const routes = [
    {
      settings: {
        provider: 'openai',
        model: 'gpt-6-luna',
        apiKey: 'unused-openai',
        maxOutputTokens: 8000,
      },
      origin: 'https://api.openai.com',
    },
    {
      settings: {
        provider: 'anthropic',
        model: 'claude-haiku-4-5',
        apiKey: 'unused-anthropic',
        maxOutputTokens: 8000,
      },
      origin: 'https://api.anthropic.com',
    },
    {
      settings: {
        provider: 'ollama',
        model: 'gemma4:e4b',
        baseUrl: 'http://127.0.0.1:11434',
        maxOutputTokens: 8000,
      },
      origin: 'http://127.0.0.1:11434',
    },
  ] as const satisfies readonly { readonly settings: TanStackAiRoute; readonly origin: string }[];

  it.each(routes)(
    'sends bounded source only to $origin when the requested provider fails',
    async ({ settings, origin }) => {
      const requests: {
        readonly url: string;
        readonly method: string;
        readonly redirect: string;
        readonly body: string;
      }[] = [];
      const fetchFixture = vi
        .fn<typeof globalThis.fetch>()
        .mockImplementation(async (input, init) => {
          const request = new Request(input, init);
          requests.push({
            url: request.url,
            method: request.method,
            redirect: request.redirect,
            body: await request.text(),
          });
          return Response.json(
            { error: { message: 'provider fixture unavailable' } },
            { status: 503 },
          );
        });
      await expect(new TanStackAiAdapter(settings, fetchFixture).propose(source)).rejects.toThrow();
      expect(fetchFixture).toHaveBeenCalledTimes(1);
      expect(requests.map(({ url }) => new URL(url).origin)).toEqual([origin]);
      expect(requests).toEqual([expect.objectContaining({ method: 'POST', redirect: 'error' })]);
      expect(requests[0]?.body).toContain(source.revision);
      expect(requests[0]?.body).toContain(source.path);
      expect(requests[0]?.body).not.toContain('unused-openai');
      expect(requests[0]?.body).not.toContain('unused-anthropic');
    },
  );

  it('rejects Ollama cloud tags and unauthorised cloud endpoints before sending', () => {
    expect(
      () =>
        new TanStackAiAdapter({
          provider: 'ollama',
          model: 'fixture:cloud',
          baseUrl: 'http://127.0.0.1:11434',
          maxOutputTokens: 8000,
        }),
    ).toThrow('Invalid inference model or provider configuration.');
    expect(
      () =>
        new TanStackAiAdapter({
          provider: 'ollama',
          model: 'fixture',
          baseUrl: 'https://ollama.com',
          maxOutputTokens: 8000,
        }),
    ).toThrow('Invalid inference model or provider configuration.');
  });

  it('refuses oversized source before starting any provider request', async () => {
    const transport = vi.fn<typeof globalThis.fetch>();
    const adapter = new TanStackAiAdapter(routes[0].settings, transport);
    await expect(
      adapter.propose({ ...source, files: [{ path: source.path, content: ' '.repeat(50_000) }] }),
    ).rejects.toThrow('Analysis evidence exceeds the worker limit.');
    expect(transport).not.toHaveBeenCalled();
  });
});
