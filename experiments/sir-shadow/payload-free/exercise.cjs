'use strict';
// A separate client process and directory per arm. Neither process receives
// the other arm's database settings or stored answers.
const { randomBytes } = require('node:crypto');
const { assert, dir, log, fail } = require('../publication/common.cjs');
const { trial } = require('../integration/paired.cjs');
const { trial: diagnose } = require('../integration/limits.cjs');
const { lines } = require('../integration/control.cjs');
async function exercise(arm, id) {
  assert(['primary', 'shadow'].includes(arm));
  assert.equal(process.env.NARYS_SHADOW_PAYLOAD_FREE === '1', arm === 'shadow');
  const list = (k) => lines(dir + '/' + k + '-' + id + '.jsonl');
  const input = list('oracle');
  assert.equal(input.length, 10);
  for (const kind of ['control', 'job', 'active']) {
    const rows = list(kind),
      worker = kind !== 'control',
      positive = kind === 'active';
    const workspace = (positive ? 'active' : worker ? 'job' : 'w') + id;
    assert.equal(rows.length, positive ? 1 : input.length);
    const secret = randomBytes(32).toString('hex');
    let previous;
    for (const row of rows) {
      const { n, revision, snapshot } = row,
        { plan } = input[n];
      assert.equal(revision, plan.revision);
      if (!worker) assert.equal(snapshot, plan.snapshotId);
      const request = { ...plan, snapshotId: snapshot };
      const { observed, first } = await trial(
        id,
        n,
        arm,
        worker,
        request,
        previous,
        secret,
        positive,
      );
      previous = first;
      assert.equal(observed.moduleCount, plan.modules.length);
      const q = observed.entries.find((e) => e.label === 'callers');
      const limit = q?.error
        ? {
            error: q.error,
            originalRows: q.metrics.rows,
            ...(await diagnose(id, arm, workspace, snapshot, plan.callee)),
          }
        : undefined;
      log({ id, n, worker, positive, revision, snapshot, observed, limit });
    }
  }
}
exercise(...process.argv.slice(2)).catch((e) => {
  fail(e);
  console.error(String(e.message).split('\n')[0].slice(0, 115));
});
