'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { check } = require('./report.cjs');

test('partial, misbound and newly refused observations cannot enter the paired workload', () => {
  const response = (n, label, hash) => ({
    phase: 'full',
    n,
    item: {
      label,
      status: 'served',
      hash,
      ms: 7,
      transport: { sql: 2, sets: 1, rows: 6, bytes: 1024 },
      stats: { blocks: 6, decodedBytes: 5120, maxWidth: 5 },
    },
  });
  const expected = [response(0, 'window', 'a'.repeat(64)), response(1, 'window', 'b'.repeat(64))];
  assert.equal(check(expected, expected).length, 2);
  for (const change of [
    (xs) => xs.pop(),
    (xs) => xs.reverse(),
    (xs) => (xs[0].phase = 'repeat'),
    (xs) => (xs[0].item.hash = xs[1].item.hash),
    (xs) => (xs[0].item.status = 'unavailable'),
    (xs) => (xs[0].item.error = 'reader-limit'),
    (xs) => (xs[1].item.transport.sql = 401),
    (xs) => (xs[1].item.stats.blocks = 8193),
  ]) {
    const xs = structuredClone(expected);
    change(xs);
    assert.throws(() => check(xs, expected));
  }
});
