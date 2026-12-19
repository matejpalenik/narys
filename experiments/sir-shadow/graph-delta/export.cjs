'use strict';
const { adapt } = require('../receipts/adapter.cjs');
// Same isolated exporter and guards as the predecessor. An edited slice
// has no whole-sequence proof. Check the recomposed inventory in addition
// to the consumer's independent full read, validation and readback.
module.exports = adapt('../export-split/export.cjs', [
  [
    "if (expected.kind === 'checked') {",
    `
    if (expected.kind === 'checked' && expected.proof.inventory) {
      assert.deepEqual({records:records.n,associations:associations.n,coverage:coverage.n,
        verified,retained:retained.n,facts:facts.n},expected.proof.inventory,'partition inventory mismatch');
      assert.equal(links.n,associations.n);
      assert.equal(contexts.n,0);
      assert.equal(runs.n,1);
    } else if (expected.kind === 'checked') {`,
  ],
]);
