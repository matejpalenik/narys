'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { application } = require('./application.cjs');
const { config } = require('./database.cjs');
const { key } = require('./publication.cjs');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
};
const token = () => randomBytes(32).toString('hex');
async function serve(lab) {
  const folder = fs.readFileSync(path.join(lab, 'webroot'), 'utf8');
  const assets = new Map([['index.html', fs.readFileSync(path.join(folder, 'index.html'))]]);
  for (const f of fs.readdirSync(path.join(folder, 'assets')))
    assets.set('/assets/' + f, fs.readFileSync(path.join(folder, 'assets', f)));
  const clients = new Map();
  function session(space) {
    if (!clients.has(space)) {
      const secret = token();
      clients.set(
        space,
        application(config(lab, space), key(lab), space, secret).then((client) => ({
          client,
          secret,
          session: token(),
        })),
      );
    }
    return clients.get(space);
  }
  const host = '127.0.0.1';
  const server = http.createServer(async (req, res) => {
    const refuse = () => {
      res.writeHead(404);
      res.end();
    };
    try {
      if (
        req.headers.host !== host + ':' + server.address().port ||
        req.method !== 'GET' ||
        req.headers['sec-fetch-site'] === 'cross-site'
      )
        return refuse();
      const url = new URL(req.url, 'http://' + req.headers.host),
        file = url.pathname;
      const route = /^\/api\/workspaces\/(w\d+)\/overview$/.exec(file);
      const entry = /^\/(w\d+)$/.exec(file);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      );
      if (route) {
        const space = route[1];
        if (!clients.has(space)) return refuse();
        const { client, secret, session: nonce } = await session(space);
        if (!(req.headers.cookie ?? '').split('; ').includes('trial=' + nonce)) return refuse();
        const response = await client.endpoint.overview(
          new Request(url, { headers: { authorization: 'Bearer ' + secret } }),
          space,
        );
        const bytes = Buffer.from(await response.arrayBuffer());
        const p = JSON.parse(bytes);
        console.log(
          JSON.stringify({
            space,
            kind: url.searchParams.get('scope'),
            status: response.status,
            bytes: bytes.length,
            revision: p.revision,
            snapshot: p.snapshotId,
            entries: p.entries?.length,
            blocks: client.stats()?.blocks,
          }),
        );
        res.writeHead(response.status, { 'content-type': 'application/json' });
        res.end(bytes);
        return;
      }
      if (entry) {
        const { session: nonce } = await session(entry[1]);
        res.setHeader('Set-Cookie', 'trial=' + nonce + '; HttpOnly; SameSite=Strict; Path=/');
      }
      const name = entry ? 'index.html' : file;
      if (!assets.has(name)) return refuse();
      res.writeHead(200, {
        'content-type': mime[path.extname(name)] ?? 'application/octet-stream',
      });
      res.end(assets.get(name));
    } catch (e) {
      console.error(e.code ?? e.name);
      refuse();
    }
  });
  const shutdown = async () => {
    server.close();
    for (const p of clients.values()) await (await p).client.close();
    clearInterval(watch);
  };
  const watch = setInterval(() => {
    if (fs.existsSync(path.join(lab, 'web-stop'))) void shutdown();
  }, 1000);
  await new Promise((resolve) => server.listen(0, host, resolve));
  fs.writeFileSync(path.join(lab, 'web-port'), String(server.address().port), { mode: 0o600 });
}
serve(process.argv[2]).catch((e) => {
  console.error(e.message.slice(0, 160));
  process.exitCode = 1;
});
