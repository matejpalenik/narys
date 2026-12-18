import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import {
  architectureComparisonFixture,
  browserWorkspace,
  groupedCallsFixture,
  publicRepositoryReplay,
  requestJourneyFiles,
  structureLimitFixture,
  structurePagingFixture,
} from './workspace-data';
import { TaskBoardPublicationFixture } from '../support/taskboard-publication-fixture';

const identities = new Map([
  ['maintainer', 401],
  ['viewer', 402],
  ['outsider', 403],
]);
const base = '/repos/' + browserWorkspace.repository;
const originalFetch = globalThis.fetch;

const directory = process.env.NARYS_TEST_FIXTURE_DIRECTORY;
if (directory === undefined) throw new Error('Run through the disposable browser fixture harness.');

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/access_token') {
    const code = new URLSearchParams(await request.text()).get('code');
    return code === null || !identities.has(code)
      ? new Response(null, { status: 400 })
      : Response.json({ access_token: code, token_type: 'bearer', scope: '', expires_in: 3600 });
  }
  if (url.origin !== 'https://api.github.com') {
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
      return originalFetch(input, init);
    throw new Error('Unexpected external request in the local workspace fixture.');
  }
  const login = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
  const id = identities.get(login);
  const path = url.pathname;
  const replaySource =
    publicRepositoryReplay.has('repository') && path.startsWith(base + '/contents/');
  if (replaySource) writeFileSync(join(directory, 'upstream-source-requested'), '');
  const anonymousPublic = login === '' && existsSync(join(directory, 'repository-is-public'));
  if (
    path === '/app/installations/456/access_tokens' &&
    request.method === 'POST' &&
    login.split('.').length === 3
  ) {
    const body: unknown = await request.json();
    if (
      JSON.stringify(body) !==
      JSON.stringify({ repositories: [browserWorkspace.repository.split('/')[1]] })
    )
      return new Response(null, { status: 403 });
    return Response.json({
      token: 'test-read',
      expires_at: new Date(Date.now() + 3600000).toISOString(),
      permissions: { contents: 'read' },
      repositories: [{ full_name: browserWorkspace.repository }],
    });
  }
  if (id === undefined && !anonymousPublic)
    return new Response(null, { status: login === '' ? 404 : 401 });
  if (replaySource) return new Response(null, { status: 503 });
  if (path === '/user') return Response.json({ id, login, name: login, email: null });
  if (path === '/user/emails')
    return Response.json([{ email: `${login}@example.test`, primary: true, verified: true }]);
  if (path === '/user/installations/456/repositories' && id === 401)
    return Response.json({
      repositories: [{ full_name: browserWorkspace.repository, default_branch: 'stable' }],
    });
  if (path === base + '/branches' && id === 401)
    return Response.json([{ name: 'stable' }, { name: 'main' }]);
  if (path === base)
    return Response.json({
      full_name: browserWorkspace.repository,
      html_url: 'https://github.com/' + browserWorkspace.repository,
      default_branch: 'main',
      private: !existsSync(join(directory, 'repository-is-public')),
      visibility: existsSync(join(directory, 'repository-is-public')) ? 'public' : 'private',
    });
  if (path === base + '/git/ref/heads/main')
    return Response.json({
      ref: 'refs/heads/main',
      object: { type: 'commit', sha: browserWorkspace.initialRevision },
    });
  if (path === base + '/contents/' + browserWorkspace.path) {
    const hold = join(directory, 'hold-source');
    if (existsSync(hold)) {
      writeFileSync(join(directory, 'source-held'), '');
      while (existsSync(hold)) await wait(20, undefined, { signal: request.signal });
    }
    if (existsSync(join(directory, 'source-transport-failure')))
      throw new TypeError('Fixture source transport disconnected.');
    const revision = url.searchParams.get('ref');
    if (revision === browserWorkspace.initialRevision) return new Response(browserWorkspace.source);
    if (revision === browserWorkspace.mergeRevision)
      return new Response(browserWorkspace.changedSource);
  }
  if (path === base + '/contents/' + architectureComparisonFixture.path) {
    const revision = url.searchParams.get('ref');
    if (revision === browserWorkspace.initialRevision)
      return new Response(architectureComparisonFixture.source);
    if (revision === browserWorkspace.mergeRevision)
      return new Response(architectureComparisonFixture.changedSource);
  }
  if (
    path.startsWith(base + '/contents/') &&
    url.searchParams.get('ref') === browserWorkspace.initialRevision
  ) {
    const sourcePath = decodeURIComponent(path.slice((base + '/contents/').length));
    const standalone = [
      structurePagingFixture,
      structureLimitFixture,
      groupedCallsFixture,
      ...requestJourneyFiles,
    ].find((fixture) => fixture.path === sourcePath);
    if (standalone !== undefined) return new Response(standalone.source);
    const bytes = TaskBoardPublicationFixture.read(sourcePath);
    if (bytes !== undefined) return new Response(new TextDecoder().decode(bytes));
  }
  return new Response(null, { status: 404 });
};
