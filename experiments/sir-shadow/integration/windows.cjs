'use strict';
// A separate private protocol. A successful replay never clears a refusal
// in the public, unpaged API. Exercise all pages against the job binding.
const { randomBytes } = require('node:crypto');
const { assert, dir, log, fail } = require('../publication/common.cjs');
const { lines } = require('./control.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { key } = require('../independent/publication.cjs');
const { config } = require('../independent/database.cjs');
const { digest } = require('../independent/journey.cjs');
const { expire } = require('./access.cjs');
const { application } = require('./application.cjs');
const { page } = require('../callers/page.cjs');
const { maxSites } = require('../callers/directory.cjs');
const { append, citations } = adapt('../callers/replay.cjs', [
  ['if (require.main === module)', 'module.exports={append,citations}; if(require.main===module)'],
]);
async function replay(id) {
  const control = lines(dir + '/oracle-' + id + '.jsonl');
  const space = 'w' + id;
  for (const { n, snapshot, revision, callers: expected } of lines(
    process.argv[3] ?? dir + '/audit-' + id + '.jsonl',
  )) {
    if (!expected) continue;
    const sessionKey = randomBytes(32);
    const walk = { id, revision, unavailable: false, renewals: 0 };
    const client = await application(
      config(dir, space),
      key(dir),
      space,
      randomBytes(32).toString('hex'),
      'shadow',
      'job' + id,
      undefined,
      walk,
    );
    const q = {
      snapshotId: snapshot,
      targetId: control[n].plan.callee,
      limit: maxSites,
      context: { kind: 'contextless' },
    };
    const callers = [],
      citationsSeen = [],
      pairs = [],
      pages = [];
    const start = performance.now();
    try {
      let target, cursor;
      do {
        const slice = await page(client, sessionKey, { ...q, cursor }, (s) => {
          for (const pair of s.rows) {
            assert(!pairs.length || pairs.at(-1).join('/') < pair.join('/'));
            pairs.push(pair);
          }
          pages.push(s.metrics);
        });
        assert.equal(slice.hasMore, !!slice.cursor);
        assert(!slice.hasMore || slice.scanned === maxSites);
        target ??= slice.target;
        assert.deepEqual(slice.target, target);
        append(callers, slice.groups);
        const ids = slice.groups.flatMap((g) => g.sites.flatMap((site) => site.evidenceIds));
        citationsSeen.push(...(await citations(client, snapshot, ids)));
        cursor = slice.cursor;
        if (pages.length === 1) {
          await expire(client.access);
          walk.unavailable = true;
          assert.equal(
            await client.api.authorizeExactSnapshot(client.access, snapshot, client.permission()),
            false,
          );
          walk.unavailable = false;
          assert.equal(
            await client.api.authorizeExactSnapshot(client.access, snapshot, client.permission()),
            true,
          );
          assert(walk.renewals > 0);
        }
      } while (cursor);
      const result = {
        response: digest({ kind: 'ready', value: { ...target, callers } }),
        sites: callers.reduce((n, c) => n + c.sites.length, 0),
        callers: callers.length,
        candidates: pairs.length,
        order: digest(pairs),
        evidence: citationsSeen.length,
        citations: digest(citationsSeen),
      };
      for (const [k, v] of Object.entries(result)) assert.equal(v, expected[k], k);
      assert.equal(pages.length, Math.max(1, Math.ceil(expected.candidates / maxSites)));
      await client.revoke();
      assert.equal(
        await client.api.authorizeExactSnapshot(client.access, snapshot, client.permission()),
        false,
      );
      log({
        id,
        n,
        snapshot,
        ...result,
        renewals: walk.renewals,
        expiredDenied: true,
        revokedDenied: true,
        pages: pages.length,
        ms: Math.round(performance.now() - start),
      });
    } finally {
      await client.close();
    }
  }
}
replay(process.argv[2]).catch((e) => {
  fail(e);
  console.error(e.message.slice(0, 104));
});
