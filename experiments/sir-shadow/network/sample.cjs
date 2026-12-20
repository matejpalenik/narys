'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { relay } = require('./relay.cjs');
const { config } = require('../independent/database.cjs');
const { application } = require('../independent/application.cjs');
const { journey, digest } = require('../independent/journey.cjs');
const { page } = require('../callers/page.cjs');

async function trial(dir, id, delay, queries) {
  const space = 'w' + id,
    settings = config(dir, space);
  assert.equal(settings.host, '127.0.0.1');
  assert.equal(settings.user, 'visitor_' + id);
  const proxy = await relay(settings.port, delay);
  const token = randomBytes(32);
  const arm =
    process.env.NARYS_SHADOW_BATCH === 'evidence'
      ? 'evidence'
      : process.env.NARYS_SHADOW_BATCH === '1'
        ? 'batch'
        : 'scalar';
  const send = (data) => console.log(JSON.stringify({ id, delay, arm, ...data }));
  let client;
  try {
    const start = performance.now();
    client = await application(
      { ...settings, port: proxy.port },
      fs.readFileSync(path.join(dir, 'verify.pem')),
      space,
      randomBytes(32).toString('hex'),
    );
    const setup = performance.now() - start;
    const calibrate = async () => {
      const obs = [];
      for (let i = 0; i < 9; i++) obs.push(await client.db.calibrate());
      return obs;
    };
    send({ setup, baseline: await calibrate() });
    async function sample(n, phase, label, read, normalize) {
      client.reset();
      const t = performance.now();
      let answer, status, hash, error;
      try {
        answer = await read();
        assert(answer);
        status = answer.kind ?? 'served';
        hash = digest(normalize(answer));
      } catch (e) {
        error = e.reason ?? e.code ?? e.name;
      }
      send({
        n,
        phase,
        entries: [
          {
            label,
            hash,
            status,
            error,
            ms: performance.now() - t,
            transport: client.db.observed(),
            stats: client.stats(),
          },
        ],
      });
      return answer;
    }
    for (const { n, plan } of queries) {
      const { snapshotId, callee: targetId } = plan;
      const window = (phase, cursor) =>
        sample(
          n,
          phase,
          cursor ? 'continued' : 'window',
          () =>
            page(client, token, {
              snapshotId,
              targetId,
              limit: 8,
              context: { kind: 'contextless' },
              cursor,
            }),
          ({ cursor, ...value }) => ({ ...value, cursor: !!cursor }),
        );
      if (delay === 2) {
        const { entries, errors, moduleCount } = await journey(client, plan);
        send({
          n,
          phase: 'full',
          entries,
          moduleCount,
          errors: errors.map(({ label, reason }) => ({ label, reason })),
        });
        await window('full');
      }
      if (n !== queries[0].n && n !== queries.at(-1).n) continue;
      for (const phase of ['first', 'repeat']) {
        for (const kind of ['overview', 'modules'])
          await sample(
            n,
            phase,
            kind,
            () =>
              client.api.overview(
                client.access,
                { snapshotId, scope: { kind } },
                client.permission(),
              ),
            (value) => ({ ...value, nextCursor: !!value.nextCursor }),
          );
        const initial = await window(phase);
        if (initial?.cursor) await window(phase, initial.cursor);
      }
    }
    send({ end: await calibrate() });
  } finally {
    try {
      await client?.close();
    } finally {
      await proxy.close();
    }
  }
}
if (require.main === module)
  trial(
    process.argv[2],
    Number(process.argv[3]),
    Number(process.argv[4]),
    JSON.parse(fs.readFileSync(0, 'utf8')),
  ).catch((e) => {
    console.error(e.name, e.code ?? '', e.stack?.split('\n')[1]);
    process.exitCode = 1;
  });
