import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  createFlaskJsonAreaFixture,
  FLASK_JSON_PATH,
  FLASK_JSON_REVISION,
  FLASK_JSON_SOURCE,
} from '../fixtures/flask-json-area';

/** Controlled GitHub and Ollama responses, preloaded only by the loopback test processes. */
class WorkspaceBoundary {
  private static readonly blob = Buffer.from(FLASK_JSON_SOURCE);
  private static readonly blobSha = createHash('sha1')
    .update(`blob ${WorkspaceBoundary.blob.length}\0`)
    .update(WorkspaceBoundary.blob)
    .digest('hex');
  private static readonly oversized = Buffer.from(
    '// This test file exceeds the starting-map input limit.\n'.repeat(1_000),
  );
  private static readonly oversizedSha = 'b'.repeat(40);
  private static readonly treeSha = 'a'.repeat(40);
  private static readonly repository = process.env.NARYS_REPOSITORY_ID ?? 'pallets/flask';
  private static readonly repositoryPath = '/repos/' + WorkspaceBoundary.repository;
  private static readonly identities = new Map([
    ['maintainer', '401'],
    ['viewer', '402'],
    ['outsider', '403'],
    ['expiring', '404'],
  ]);

  static install(directory: string): void {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.origin === 'http://127.0.0.1:4419' && url.pathname === '/api/chat') {
        const proposal = await createFlaskJsonAreaFixture().model.propose({
          revision: FLASK_JSON_REVISION,
          path: FLASK_JSON_PATH,
          files: [{ path: FLASK_JSON_PATH, content: FLASK_JSON_SOURCE }],
          signal: request.signal,
        });
        const chunk = {
          model: 'narys-test-model',
          created_at: new Date().toISOString(),
          message: { role: 'assistant', content: JSON.stringify(proposal) },
          done: true,
          done_reason: 'stop',
        };
        return new Response(JSON.stringify(chunk) + '\n', {
          headers: { 'Content-Type': 'application/x-ndjson' },
        });
      }
      if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/access_token') {
        const code = new URLSearchParams(await request.text()).get('code');
        if (code === null || !this.identities.has(code)) return new Response(null, { status: 400 });
        return Response.json({
          access_token: code,
          token_type: 'bearer',
          scope: '',
          expires_in: code === 'expiring' ? 45 : 3600,
        });
      }
      if (url.origin === 'https://api.github.com') return this.github(url, request, directory);
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
        return originalFetch(input, init);
      throw new Error('Unexpected external request in the local workspace fixture.');
    };
  }

  private static github(url: URL, request: Request, directory: string): Response {
    const bearer = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
    const accountId = this.identities.get(bearer);
    const path = url.pathname;
    const base = this.repositoryPath;
    if (path === '/user' && accountId !== undefined) {
      return Response.json({
        id: Number(accountId),
        login: bearer,
        name: `Fixture ${bearer}`,
        email: null,
      });
    }
    if (path === '/user/emails' && accountId !== undefined) {
      return Response.json([
        { email: `${bearer}@example.test`, primary: true, verified: true, visibility: null },
      ]);
    }
    if (
      path === '/app/installations/123/access_tokens' &&
      request.method === 'POST' &&
      bearer.split('.').length === 3
    ) {
      return Response.json(
        {
          token: 'narys-test-installation',
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          permissions: { contents: 'read' },
          repositories: [{ full_name: this.repository }],
        },
        { status: 201 },
      );
    }
    if (bearer === 'viewer' && existsSync(join(directory, 'github-denied'))) {
      return new Response(null, { status: 404 });
    }
    if (bearer === 'viewer' && existsSync(join(directory, 'github-unavailable'))) {
      return new Response(null, { status: 503 });
    }
    if (accountId === undefined && bearer !== 'narys-test-installation')
      return new Response(null, { status: 401 });

    if (path === base) {
      return Response.json({
        full_name: this.repository,
        html_url: 'https://github.com/' + this.repository,
        default_branch: 'main',
      });
    }
    if (path === `${base}/git/ref/heads/main`)
      return Response.json({
        ref: 'refs/heads/main',
        object: {
          type: 'commit',
          sha: existsSync(join(directory, 'advanced-branch'))
            ? 'd'.repeat(40)
            : FLASK_JSON_REVISION,
        },
      });
    if (path === `${base}/commits/main` || path === `${base}/commits/${FLASK_JSON_REVISION}`) {
      return Response.json({ sha: FLASK_JSON_REVISION, commit: { tree: { sha: this.treeSha } } });
    }
    if (path === `${base}/git/trees/${this.treeSha}`) {
      return Response.json({
        truncated: false,
        tree: [
          {
            path: 'src/oversized.ts',
            type: 'blob',
            sha: this.oversizedSha,
            size: this.oversized.length,
          },
          { path: FLASK_JSON_PATH, type: 'blob', sha: this.blobSha, size: this.blob.length },
        ],
      });
    }
    if (path === `${base}/git/blobs/${this.oversizedSha}`) {
      return Response.json({
        encoding: 'base64',
        content: this.oversized.toString('base64'),
        size: this.oversized.length,
      });
    }
    if (path === `${base}/git/blobs/${this.blobSha}`) {
      return Response.json({
        encoding: 'base64',
        content: this.blob.toString('base64'),
        size: this.blob.length,
      });
    }
    return new Response(null, { status: 404 });
  }
}

const directory = process.env.NARYS_TEST_FIXTURE_DIRECTORY;
if (directory === undefined) throw new Error('Run through the disposable browser fixture harness.');
WorkspaceBoundary.install(directory);
