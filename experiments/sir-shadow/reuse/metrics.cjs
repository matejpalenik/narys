'use strict';
// A source record identifier is useful for comparisons but should not be
// published as a reusable pointer. Keep only a digest in the results.
const { hash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
for (const line of readFileSync(0, 'utf8').trim().split('\n')) {
  const { witness, ...row } = JSON.parse(line);
  const { sourceId, blocks, bytes } = witness;
  assert.match(sourceId, /^urn:narys:sir:record:[a-f0-9]{64}$/);
  console.log(
    JSON.stringify({ ...row, witness: { blocks, bytes, sourceDigest: hash('sha256', sourceId) } }),
  );
}
