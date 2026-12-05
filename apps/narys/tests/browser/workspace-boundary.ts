import { browserWorkspace } from './workspace-data';

const identities = new Map([
  ['maintainer', 401],
  ['viewer', 402],
  ['outsider', 403],
]);
const base = '/repos/' + browserWorkspace.repository;
const originalFetch = globalThis.fetch;

if (process.env.NARYS_TEST_FIXTURE_DIRECTORY === undefined)
  throw new Error('Run through the disposable browser fixture harness.');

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
  if (id === undefined) return new Response(null, { status: 401 });
  const path = url.pathname;
  if (path === '/user') return Response.json({ id, login, name: login, email: null });
  if (path === '/user/emails')
    return Response.json([{ email: `${login}@example.test`, primary: true, verified: true }]);
  if (path === base)
    return Response.json({
      full_name: browserWorkspace.repository,
      html_url: 'https://github.com/' + browserWorkspace.repository,
      default_branch: 'main',
    });
  if (path === base + '/git/ref/heads/main')
    return Response.json({
      ref: 'refs/heads/main',
      object: { type: 'commit', sha: browserWorkspace.initialRevision },
    });
  if (path === base + '/contents/' + browserWorkspace.path) {
    const revision = url.searchParams.get('ref');
    if (revision === browserWorkspace.initialRevision) return new Response(browserWorkspace.source);
    if (revision === browserWorkspace.mergeRevision)
      return new Response(browserWorkspace.changedSource);
  }
  return new Response(null, { status: 404 });
};
