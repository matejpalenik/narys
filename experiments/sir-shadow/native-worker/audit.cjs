'use strict';
// A separate offline verifier. The integration controls reconstruct what the
// primary worker should have published. This callback compares their output
// against the worker receipt and a second replay from the signed base.
const { assert, fail } = require('../publication/common.cjs');
const { observe } = require('../integration/bind.cjs');
const { run: active } = require('../integration/positive.cjs');
const { SirDraft, I } = require('../qualification/reference/baseline/env.cjs');
const { restore } = require('../qualification/reference/reader.cjs');
const { visitor } = require('./database.cjs');
const { excerpts } = require('./base.cjs');
const { decode, overlay } = require('./receipt.cjs');
const { restorePublished, retainedProof } = require('./delta.cjs');

function* retained(view, extra) {
  yield* excerpts(view);
  for (const x of extra.extraBytes) {
    const span = extra.records.find((r) => r.id === x.spanId);
    yield {
      ...x,
      span,
      revisionId: span.revisionId,
      origin: view.origin,
      bytes: Buffer.from(x.data, 'base64'),
    };
  }
}

async function verify(_db, expected, key, view, job) {
  const { space, workspace, snapshot } = expected;
  const session = await visitor(workspace);
  let row;
  try {
    const result = await session.query(
      'select * from native.delivery where workspace=$1 and snapshot=$2',
      [workspace, snapshot],
    );
    assert.equal(result.rowCount, 1);
    [row] = result.rows;
  } finally {
    await session.end();
  }
  const p = decode(key, row, space, workspace, snapshot);
  const extra = overlay(p);
  for (const k of ['root', 'revision', 'base', 'originalRun', 'target'])
    assert.deepEqual(p[k], expected[k], k);
  for (const k of ['runs', 'gaps', 'facts', 'coverage', 'records', 'extraBytes'])
    assert.deepEqual(extra[k], expected[k] ?? [], k);
  assert.deepEqual(p.delta.ticks, job.lanes);
  assert.deepEqual(retainedProof(retained(view, extra)), p.delta.proof);
  assert.equal(p.delta.proof.n, job.retained);
  assert.equal(p.delta.structural, job.structural);
  global.gc?.();
  const base = SirDraft.deterministic(restore({ ...view, run: p.delta.runs[0] }).body).candidate();
  const { snapshotId, ...body } = restorePublished(base, p);
  assert.equal(snapshotId, I.snapshotId(body), 'native replay changed canonical identity');
  return row.body.length + row.signature.length;
}
module.exports = { retained };
if (require.main === module) {
  const [, , id, mode] = process.argv;
  (mode === 'positive' ? active(id, verify) : observe(id, undefined, verify)).catch((e) => {
    fail(e);
    console.error(String(e.message).split('\n')[0].slice(0, 120));
  });
}
