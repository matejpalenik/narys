'use strict';
// Preserve the original failed requests and measure exactly where the
// unpaginated query stops. Never return an answer after failed authorization.
const { randomBytes } = require('node:crypto');
const { app, assert, dir, log, fail, budget } = require('../publication/common.cjs');
const { DirectCallers } = app('@narys/projection/engine');
const { config } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { lines } = require('./control.cjs');
const { application } = require('./application.cjs');

async function trial(id, arm, workspace, snapshotId, targetId) {
  const space = 'w' + id;
  const client = await application(
    config(dir, space),
    key(dir),
    space,
    randomBytes(32).toString('hex'),
    arm,
    workspace,
  );
  try {
    const { db, access, api } = client;
    const c = budget({}),
      auth = client.permission(c);
    const allowed = () => api.authorizeExactSnapshot(access, snapshotId, auth);
    assert(await allowed());
    const t = await db.resolve(workspace, snapshotId, c);
    assert.equal(t.kind, 'ready');
    let stage = 'returned';
    const r = await db
      .read(t.value, c, (reader) =>
        DirectCallers.read(reader, { targetId, snapshotId, context: { kind: 'contextless' } }, c),
      )
      .catch((error) => {
        if (error.reason !== 'reader-limit') throw error;
        stage = 'thrown';
        return { kind: 'failed', reason: error.reason };
      });
    const before = c.metrics();
    const after = await allowed().catch((error) => {
      if (error.reason !== 'reader-limit') throw error;
      return error.reason;
    });
    const metrics = c.metrics();
    // A new check with its own limit diagnoses a refusal. It must not be used
    // to fill in or retry any portion of the rejected request.
    const separate = await api.authorizeExactSnapshot(access, snapshotId, client.permission());
    return {
      result: r.kind === 'failed' ? r.reason : r.kind,
      stage,
      after,
      separate,
      rowsBefore: before.rows,
      rows: metrics.rows,
      statements: metrics.statements,
    };
  } finally {
    await client.close();
  }
}
async function run(id) {
  const oracle = lines(dir + '/oracle-' + id + '.jsonl');
  const live = lines(dir + '/live-' + id + '.jsonl');
  const rows = lines(dir + '/paired-' + id + '.jsonl');
  for (const row of [...rows, ...live]) {
    const { n, worker, snapshot } = row;
    const workspace = (live.includes(row) ? 'active' : worker ? 'job' : 'w') + id;
    const item = row.compared.find((x) => x.label === 'callers');
    if (!item || item.status !== 'unserved') continue;
    const observed = {};
    for (const arm of ['primary', 'shadow']) {
      const first = row[arm].entries.find((e) => e.label === 'callers');
      observed[arm] = {
        error: first.error,
        originalRows: first.metrics.rows,
        ...(await trial(id, arm, workspace, snapshot, oracle[n].plan.callee)),
      };
    }
    log({ id, n, snapshot, ...observed });
  }
}
module.exports = { trial };
if (require.main === module) run(process.argv[2]).catch(fail);
