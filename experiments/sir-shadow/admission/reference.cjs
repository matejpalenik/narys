'use strict';
// A separate comparison process. Only this process opens the historical
// verifier store. Never make these digests or grants validation inputs.
const { assert, fs, log, hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { binding, readGrant } = require('../qualification/reference/binding.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { ARCHIVE, NATIVE_CONTROL } = process.env;
const bytes = fs.readFileSync(NATIVE_CONTROL + '/evidence/native.jsonl');
assert.equal(hash(bytes), 'd745d175705d7308173391a165924787426c1bd0db789f4a4977f98fac88abd7');
const results = bytes.toString().trim().split('\n').map(JSON.parse);
const db = new Blocks(ARCHIVE);
try {
  for (const [index, row] of results.entries()) {
    const n = readNative(db, index);
    const grant = readGrant(db, index, n);
    for (const key of [
      'index',
      'revision',
      'assembly',
      'content',
      'root',
      'ordered',
      'scope',
      'profile',
      'implementation',
    ])
      assert.equal(grant[key], row[key], key);
    assert.equal(row.report.ordered, grant.ordered);
    log({
      index,
      revision: grant.revision,
      binding: binding(n, index),
      excerpts: row.report.excerpts,
      verified: row.report.verified,
      retained: row.report.retained,
    });
  }
} finally {
  db.close();
}
