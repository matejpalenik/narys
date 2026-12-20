'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { application } = require('./application.cjs');
const { journey } = require('./journey.cjs');
const { config } = require('./database.cjs');

// The controller sends request parameters only. Control digests, scenes,
// source, credentials of other roles and the writer archive stay outside.
async function replay(dir, id, queries) {
  const space = 'w' + id;
  const client = await application(
    config(dir, space),
    fs.readFileSync(path.join(dir, 'verify.pem')),
    space,
    randomBytes(32).toString('hex'),
  );
  let prev;
  try {
    for (const { n, plan } of queries) {
      const result = await journey(client, plan);
      const { first, entries, moduleCount, errors } = result;
      let stale = 0;
      if (prev && prev.first) {
        const scope = { kind: 'modules' };
        const input = { snapshotId: plan.snapshotId, scope, cursor: prev.first };
        const x = await client.api
          .overview(client.access, input, client.permission())
          .catch((e) => {
            if (e.name !== 'ProjectionScopeError' && e.reason !== 'invalid-selection') throw e;
          });
        assert.equal(x, undefined);
        stale++;
      }
      prev = { first };
      if (n === queries.length - 1 && queries.length === 10)
        assert.equal(client.active, plan.snapshotId);
      console.log(
        JSON.stringify({
          id,
          n,
          moduleCount,
          entries,
          errors: errors.map(({ label, reason }) => ({ label, reason })),
          stale,
        }),
      );
      if (errors.length)
        console.error(
          n,
          errors.map((e) => [e.label, e.reason, e.message, e.where?.split('/').at(-1)]),
        );
    }
    for (const name of [
      '../replica/oracle.cjs',
      '../cross-repository/oracle.cjs',
      '../qualification/reference/git-input.cjs',
      '../assembly/build.cjs',
    ])
      assert(!require.cache[require.resolve(name)], 'unexpected reader import');
  } finally {
    await client.close();
  }
}
if (require.main === module)
  replay(process.argv[2], Number(process.argv[3]), JSON.parse(fs.readFileSync(0, 'utf8'))).catch(
    (e) => {
      console.error(
        e.message.slice(0, 200),
        e.stack
          .split('\n')
          .filter((l) => l.trim().startsWith('at '))
          .slice(0, 3),
      );
      process.exitCode = 1;
    },
  );
