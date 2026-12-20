'use strict';
// Post-publication only. The worker never imports this module. Compare
// independently signed manifests and the actual bytes of every stored block.
const { assert, dir, hash, fail, fs } = require('../publication/common.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { key, verifyBlock } = require('../independent/publication.cjs');
const { lines } = require('../integration/control.cjs');
const { prepared } = require('../native-worker/base.cjs');
const { audit } = require('../standalone-worker/audit.cjs');
const { root, settings } = require('../standalone-worker/isolation.cjs');
const { release } = require('../reuse/scope.cjs');
const { createHash } = require('node:crypto');

function content(pin) {
  const { release, policy, receipt, ...body } = pin;
  for (const v of [release, policy, receipt]) assert(v);
  return body;
}
async function physical(db, space, n, table) {
  assert(['block', 'compat'].includes(table));
  const h = createHash('sha256');
  let bytes = 0;
  const { rows } = await db.query(
    'select key,v from compact.' + table + ' where space=$1 and first_n=$2 order by key',
    [space, n],
  );
  for (const { key: k, v } of rows) {
    verifyBlock(k, v);
    bytes += k.length + v.length;
    h.update(k).update(hash(v));
  }
  return { count: rows.length, bytes, digest: h.digest('hex') };
}
async function inspect(db, arm, space, n) {
  const r = await db.query(
    'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.n=$2 and h.n>=p.n',
    [space, n],
  );
  assert.equal(r.rowCount, 1);
  const pin = decode(key(root + '/' + arm), r.rows[0]);
  assert.equal(pin.n, n);
  const block = await physical(db, space, n, 'block');
  const compat = await physical(db, space, n, 'compat');
  return {
    pin,
    manifest: hash(r.rows[0].body),
    proof: { content: hash(JSON.stringify(content(pin))), block, compat },
  };
}
async function bases(id, environment) {
  const { shadow } = settings();
  const a = await connect(config(root)),
    b = await connect(shadow);
  try {
    const rows = lines(dir + '/source-' + id + '.jsonl');
    assert.equal(rows.length, 10);
    const out = [];
    const space = 'w' + id;
    for (const [n, r] of rows.entries()) {
      assert.equal(Number(r.id), id);
      assert.equal(n, r.n);
      const control = await inspect(a, 'primary', space, n),
        trial = await inspect(b, 'shadow', space, n);
      const { pin: p } = trial;
      const stage = prepared(id, n, space);
      assert.deepEqual(p, stage.pin);
      assert.equal(stage.binding, trial.manifest);
      assert.equal(p.release, environment.code);
      assert.equal(p.policy, 'source-worker/1');
      assert.equal(
        p.receipt,
        hash(
          JSON.stringify([
            p.policy,
            environment,
            p.input,
            p.binding,
            p.ordered,
            stage.retained,
            p.assembly,
          ]),
        ),
      );
      assert.notEqual(trial.manifest, control.manifest);
      assert.deepEqual(content(p), content(control.pin));
      assert.deepEqual(control.proof, trial.proof);
      for (const k of ['snapshot', 'revision', 'root', 'indexRoot', 'input', 'ordered', 'blocks'])
        assert.equal(r[k], p[k]);
      assert.equal(p.parent, n ? rows[n - 1].revision : null);
      assert.equal(p.bytes, r.payloadBytes);
      assert.equal(p.aux, r.compat.count);
      for (const [kind, stat] of [
        ['block', r.written],
        ['compat', r.compat],
      ]) {
        assert.equal(trial.proof[kind].count, stat.inserted);
        assert.equal(trial.proof[kind].bytes, stat.added);
      }
      out.push({
        ...r,
        primary: control.manifest,
        shadow: trial.manifest,
        content: trial.proof.content,
        before: control.proof,
        after: trial.proof,
        assembly: p.assembly,
        sourceEvidence: p.evidence,
        retained: stage.retained,
      });
    }
    return out;
  } finally {
    await a.end();
    await b.end();
  }
}
async function run() {
  assert.equal(process.env.S, dir + '/worker');
  const environment = await release();
  assert(!key(dir).equals(key(root + '/primary')));
  const ids = process.argv[2] === undefined ? [...pins.keys()] : [Number(process.argv[2])];
  for (const id of ids) {
    assert(pins[id]);
    const rows = await bases(id, environment);
    await audit(id, rows);
    if (process.env.BASE_REPORT)
      fs.appendFileSync(
        process.env.BASE_REPORT,
        rows.map((row) => JSON.stringify(row) + '\n').join(''),
      );
  }
}
run().catch((e) => {
  fail(e);
  console.error(e.message.split('\n')[0].slice(0, 132));
});
