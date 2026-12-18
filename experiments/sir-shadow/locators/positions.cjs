'use strict';
const assert = require('node:assert/strict');
const { at, vector } = require('../qualification/reference/blocks.cjs');

// The primary packs shards in first-occurrence order, padding to pages of
// 128. Verify every address against the actual binder before using this rule.
const width = 128;
const format = 'primary-spans/v1';
function ranges(db, entries, positions) {
  const byShard = new Map();
  let ordinal = 0,
    count = 0;
  for (const { lane, shard, slot } of entries) {
    count++;
    if (lane === 1) continue;
    const position = positions[ordinal++];
    assert(Number.isSafeInteger(position) && position >= 0, 'unbound primary record');
    if (!byShard.has(shard)) byShard.set(shard, [position, 0, shard]);
    const range = byShard.get(shard);
    assert.equal(range[1], slot, 'reordered or duplicate compact slot');
    assert.equal(range[0] + slot, position, 'displaced primary record');
    range[1]++;
  }
  assert.equal(ordinal, positions.length, 'missing compact records');
  const rows = [...byShard.values()];
  let next = 0;
  for (const [base, count] of rows) {
    assert.equal(base, next, 'position gap or overlap');
    next += width * Math.ceil(count / width);
  }
  return {
    count,
    scratchBytes: positions.byteLength,
    root: { format, spans: vector(db, format, rows) },
  };
}

function translate(db, root, position, control) {
  assert.equal(root.format, format);
  assert(Number.isSafeInteger(position) && position >= 0, 'invalid record position');
  let lo = 0,
    hi = root.spans[0];
  while (lo < hi) {
    control.charge('items', 1);
    const mid = Math.floor((lo + hi) / 2);
    const [start, count, shard] = at(db, format, root.spans, mid);
    if (position < start) hi = mid;
    else if (position >= start + count) lo = mid + 1;
    else return [shard, position - start];
  }
  throw Error('position in padding or outside directory');
}
module.exports = { ranges, translate };
