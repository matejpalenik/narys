'use strict';
// Initialize the same Node environment as the Next CLI before NextResponse loads.
require('node:module').createRequire(require('node:path').resolve('apps/narys/package.json'))(
  'next/dist/server/node-environment',
);
const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { app, assert, dir, fs, log, fail } = require('../publication/common.cjs');
const next = app('next');
const { key } = require('../independent/publication.cjs');
const { config } = require('../independent/database.cjs');
const { application } = require('./application.cjs');
const { lines } = require('./control.cjs');
const { routes } = require('./routes.cjs');
const issue = () => randomBytes(32).toString('hex');

async function serve(arm, count, probe) {
  assert(['primary', 'shadow'].includes(arm));
  const hostname = '127.0.0.1';
  const scratch = dir + (probe ? '/smoke-' : '/browser-') + arm;
  const symbol = Symbol.for('narys.test.workspace');
  const instance = next({ dev: false, dir: dir + '/next', hostname });
  await instance.prepare();
  const handler = instance.getRequestHandler();
  const sessions = new Map();
  let origin;
  const denied = () => new Response(null, { status: 404 });
  // The local host supplies only the test session and data source. Requests
  // still cross the app router, access checks, wire decoder and engine.
  process[symbol] = async (method, request, workspace) => {
    const s = sessions.get(workspace);
    if (!s || !(request.headers.get('cookie') ?? '').split('; ').includes('trial=' + s.token))
      return denied();
    const headers = new Headers(request.headers);
    headers.set('authorization', 'Bearer ' + s.secret);
    const forwarded = new Request(request.url, {
      method: request.method,
      headers,
      signal: request.signal,
      ...(request.method === 'POST' && { body: await request.arrayBuffer() }),
    });
    const response = await s.client.endpoint[method](forwarded, workspace);
    log({ arm, workspace, method, status: response.status });
    return response;
  };
  async function start(workspace, source) {
    const space = workspace.replace(/^(job|active)/, 'w');
    const secret = issue(),
      token = issue();
    const client = await application(
      config(dir, space),
      key(dir),
      space,
      secret,
      arm,
      workspace,
      source,
    );
    await sessions.get(workspace)?.client.close();
    const saved = { secret, client, token };
    sessions.set(workspace, saved);
    return saved;
  }
  const server = http.createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== new URL(origin).host ||
        req.headers['sec-fetch-site'] === 'cross-site'
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      const match = /^\/((w|job|active)(\d+))$/.exec(req.url);
      if (match && req.method === 'GET') {
        if (Number(match[3]) >= count) {
          res.writeHead(404);
          res.end();
          return;
        }
        const { token } = await start(match[1]);
        res.setHeader('Set-Cookie', 'trial=' + token + '; HttpOnly; SameSite=Strict; Path=/');
      }
      await handler(req, res);
    } catch (e) {
      fail(e);
      res.end();
      process.exitCode = 1;
    }
  });
  await new Promise((resolve) => server.listen(0, hostname, resolve));
  origin = 'http://' + hostname + ':' + server.address().port;
  try {
    // Explicit historical API requests remain valid while the active map
    // is withheld. Do not select a historical pin on behalf of the UI.
    for (let id = 0; id < count; id++) {
      const plans = lines(dir + '/oracle-' + id + '.jsonl');
      const outcomes = lines(dir + '/paired-' + id + '.jsonl').filter((x) => x.worker);
      const workspace = 'job' + id;
      if (!probe) assert.equal(outcomes.length, plans.length);
      for (const row of probe ? outcomes.slice(0, 1) : outcomes) {
        const source = require('./pinned.cjs').pinned(id, row.revision);
        const { client, token, secret } = await start(workspace, source);
        const send = async (req) => {
          const u = new URL(req.url);
          const headers = new Headers({ 'content-type': 'application/json' });
          if (req.headers.get('authorization') === 'Bearer ' + secret)
            headers.set('cookie', 'trial=' + token);
          return fetch(origin + u.pathname + u.search, {
            headers,
            method: req.method,
            ...(req.method === 'POST' && { body: await req.arrayBuffer() }),
          });
        };
        const endpoint = { overview: send, project: send, inspect: send };
        const plan = { ...plans[row.n].plan, snapshotId: row.snapshot };
        const result = await routes(
          { ...client, endpoint },
          secret,
          plan,
          row[arm].entries,
          source,
        );
        assert.deepEqual(result, row[arm].http);
        log({ id, n: row.n, arm, historical: true, source: source.result() });
      }
    }
    fs.writeFileSync(scratch + '/web-port', String(server.address().port), {
      mode: 0o600,
      flag: 'wx',
    });
    for (let tick = 0; !fs.existsSync(scratch + '/web-stop'); tick++) {
      assert(tick < 1200, 'browser timeout');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } finally {
    server.close();
    for (const s of sessions.values()) await s.client.close();
    await instance.close();
    delete process[symbol];
  }
}
serve(process.argv[2], Number(process.argv[3]), process.argv[4] === 'probe').then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    fail(e);
    console.error(e.message.slice(0, 100));
    process.exit(1);
  },
);
