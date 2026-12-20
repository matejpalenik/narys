'use strict';
// Deliberately offline. Only the original, restricted snapshot readers are
// available to this replay. The API never calls this full export.
const { assert, dir, log, fail, hash } = require('../publication/common.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { open, transport } = require('../independent/reader.cjs');
const { lines } = require('../integration/control.cjs');
const { original } = require('../integration/bind.cjs');
const { visitor } = require('../native-worker/database.cjs');
const { decode: delivery, overlay } = require('../native-worker/receipt.cjs');
const { retained } = require('../native-worker/audit.cjs');
const { restorePublished, retainedProof } = require('../native-worker/delta.cjs');
const { SirDraft, I } = require('../qualification/reference/baseline/env.cjs');
const { restore } = require('../qualification/reference/reader.cjs');
const reference = __dirname + '/../native-worker/results/';
const receipts = lines(reference + 'publications.jsonl');
const pins = lines(reference + 'pins.jsonl');

async function verify(view, binding, pin, workspace, job, expected) {
  const db = await visitor(workspace);
  let row;
  try {
    const result = await db.query(
      'select * from native.delivery where workspace=$1 and snapshot=$2',
      [workspace, job.snapshot],
    );
    assert.equal(result.rowCount, 1);
    row = result.rows[0];
  } finally {
    await db.end();
  }
  const p = delivery(key(dir), row, pin.space, workspace, expected.snapshot);
  assert.equal(p.revision, expected.revision);
  assert.equal(p.base, pin.snapshot);
  assert.equal(p.binding, binding);
  assert.equal(p.root, pin.root);
  assert.equal(p.originalRun, pin.run.id);
  assert.deepEqual(p.delta.ticks, job.lanes);
  assert.deepEqual(p.origin, pin.origin);
  assert.deepEqual(p.target.origins, [pin.origin]);
  assert.equal(p.delta.structural, job.structural);
  const proof = retainedProof(retained(view, overlay(p)));
  assert.deepEqual(proof, p.delta.proof);
  assert.deepEqual(proof, expected.retained);
  assert.equal(proof.n, job.retained);
  global.gc?.();
  const base = SirDraft.deterministic(restore({ ...view, run: p.delta.runs[0] }).body).candidate();
  const { snapshotId, ...body } = restorePublished(base, p);
  assert.equal(snapshotId, expected.snapshot);
  assert.equal(I.snapshotId(body), snapshotId);
  return { snapshotId, proof };
}
async function replay(id) {
  const space = 'w' + id,
    authority = key(dir),
    db = await connect(config(dir, space));
  const list = (k) => lines(dir + '/' + k + '-' + id + '.jsonl');
  const controls = list('control'),
    jobs = list('job'),
    active = list('active');
  assert.equal(controls.length, 10);
  assert.equal(jobs.length, 10);
  assert.equal(active.length, 1);
  const blocks = new Map();
  const port = {
    get: (p, k, aux) => {
      assert(!aux);
      const b = blocks.get(k.toString('hex'));
      assert(b && b.first_n <= p.n);
      return b;
    },
  };
  try {
    for (const [n, c] of controls.entries()) {
      const start = performance.now();
      const expected = pins.find((x) => x.id === id && x.n === n);
      assert.equal(c.digest, expected.structural.digest);
      assert.equal(c.revision, expected.revision);
      assert.equal(c.snapshot, expected.structural.app.snapshot);
      const pinRows = await db.query('select * from compact.pin where n=$1 and space=$2', [
        n,
        space,
      ]);
      assert.equal(pinRows.rowCount, 1);
      const [signed] = pinRows.rows,
        pin = decode(authority, signed);
      assert.equal(pin.revision, c.revision);
      assert.equal(pin.snapshot, c.snapshot);
      for (const b of (
        await db.query('select key,v,first_n from compact.block where space=$1 and first_n=$2', [
          space,
          n,
        ])
      ).rows)
        blocks.set(b.key.toString('hex'), b);
      const view = open(transport(port, pin), n, { maxMemo: 32768 });
      original(view, c);
      global.gc?.();
      const workers = [];
      for (const positive of n === 0 ? [false, true] : [false]) {
        const job = positive ? active[0] : jobs[n],
          workspace = (positive ? 'active' : 'job') + id;
        const refs = receipts.filter((x) => x.id === id && x.n === n && x.positive === positive);
        assert.equal(refs.length, 1);
        workers.push({
          positive,
          ...(await verify(view, hash(signed.body), pin, workspace, job, refs[0])),
        });
        global.gc?.();
      }
      log({ id, n, digest: c.digest, workers, ms: Math.round(performance.now() - start) });
    }
  } finally {
    await db.end();
  }
}
replay(Number(process.argv[2])).catch((e) => {
  fail(e);
  console.error(String(e.message).split('\n')[0].slice(0, 115));
});
