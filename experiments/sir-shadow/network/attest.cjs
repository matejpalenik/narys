'use strict';
// A fresh signing authority changes partial validation commitments. Check
// each real signature, then account for the exact prior frame digest using
// only the previous receipt in a diagnostic copy. Never write a manifest.
const path = require('node:path');
const assert = require('node:assert/strict');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { verify } = require('../independent/repeat.cjs');
const { pins, digest: archive } = require('../independent/worker.cjs');
const { digest, lines } = require('./local.cjs');

async function controls(lab, id) {
  const root = path.join(lab, 'worker');
  const { rows } = await verify(path.join(root, String(id)), id, pins[id], root, archive);
  return rows.second.map(({ proof, basis }, n) => {
    const receipt = proof ?? basis;
    const { commitment, ...common } = receipt;
    const partial = commitment !== undefined;
    if (partial) assert.match(commitment, /^[a-f0-9]{64}$/);
    return { id, n, partial, receipt: digest(receipt), common: digest(common) };
  });
}
async function attest(lab) {
  const current = lines(path.join(lab, 'results/frames.jsonl'));
  const prior = lines(path.join(__dirname, '../callers/results/frames.jsonl'));
  const basis = lines(path.join(__dirname, 'results/basis.jsonl'));
  assert.equal(current.length, prior.length);
  assert.equal(current.length, basis.length);
  const rows = [];
  for (const id of pins.keys()) {
    const after = await controls(lab, id);
    const space = 'w' + id;
    const db = await connect(config(lab, space));
    try {
      const result = await db.query('select * from compact.pin where space=$1 order by n', [space]);
      assert.equal(result.rows.length, after.length);
      for (const [n, row] of result.rows.entries()) {
        const position = rows.length;
        const p = decode(key(lab), row);
        assert.equal(p.n, n);
        const { signature, ...frame } = row;
        const { receipt, ...bound } = basis[position];
        assert.deepEqual({ ...bound, receipt: p.receipt }, after[n]);
        assert.equal(digest(frame), current[position].frame);
        const changed = p.receipt !== receipt;
        if (changed) assert(bound.partial);
        const accounted = digest({ ...frame, body: JSON.stringify({ ...p, receipt }) });
        assert.equal(accounted, prior[position].frame, 'unexplained frame difference');
        rows.push({ id, n, changed, frame: current[position].frame, accounted });
      }
    } finally {
      await db.end();
    }
  }
  assert.equal(rows.length, current.length);
  return rows;
}
async function main(lab, mode) {
  if (mode === '--basis') {
    for (const id of pins.keys())
      for (const item of await controls(lab, id)) console.log(JSON.stringify(item));
  } else console.log(JSON.stringify(await attest(lab), null, 2));
}
if (require.main === module)
  main(...process.argv.slice(2)).catch((e) => {
    console.error(
      e.name,
      e.stack.split('\n').find((x) => x.includes('attest.cjs')),
    );
    process.exitCode = 1;
  });
