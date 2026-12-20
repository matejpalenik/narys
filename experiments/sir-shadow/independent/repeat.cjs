'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { collect } = require('../cross-repository/run.cjs');
const { compare } = require('../cross-repository/verify.cjs');
const { createHash } = require('node:crypto');
function exact(pin, rows, cold) {
  const result = compare(pin, 10, { ...rows, cold });
  assert.equal(result.rawMismatches, 0, 'original JSON must equal the independent producer bytes');
  return result;
}
async function verify(dir, id, pin, root, digest) {
  const rows = collect(dir),
    prior = collect(path.resolve(__dirname, '../cross-repository/results', String(id)));
  assert.deepEqual(rows.inputs, prior.inputs);
  const result = exact(pin, rows, prior.cold);
  // The issuer fingerprint is part of the partial-check seal. Require exact
  // agreement between two runs under *this* authority and compare every
  // independently reproducible field against the previous authority.
  let reissued = 0;
  for (const [i, row] of rows.second.entries()) {
    const old = prior.second[i].proof,
      next = row.proof;
    if (old?.commitment) {
      assert.match(next.commitment, /^[a-f0-9]{64}$/);
      assert.notEqual(old.commitment, next.commitment);
      assert.deepEqual({ ...next, commitment: old.commitment }, old);
      reissued++;
    } else assert.deepEqual(next, old);
  }
  const archive = await digest(dir);
  assert.equal(
    archive,
    createHash('sha256')
      .update(fs.readFileSync(path.join(dir, 'first-build/archive/blocks.sqlite')))
      .digest('hex'),
  );
  const record = {
    ...result,
    exporter: createHash('sha256')
      .update(fs.readFileSync(require.resolve('./draft4.cjs')))
      .digest('hex'),
    reissued,
    archive,
    release: fs.readFileSync(path.join(root, 'trust/release'), 'utf8').trim(),
  };

  return { record, rows };
}
module.exports = { verify, exact };
