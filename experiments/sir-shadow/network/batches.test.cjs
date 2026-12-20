'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectBatch, ordered } = require('./batches.cjs');
const keys = Array.from({ length: 34 }, (_, i) => i.toString(16).padStart(64, '0'));
const q = { space: 'w0', n: 0, aux: true, limit: 2000, keys: keys.slice(0, 3) };
const rows = keys.map((k) => ({
  key: Buffer.from(k, 'hex'),
  v: Buffer.from([Number.parseInt(k, 16)]),
}));
test('membership, ordering and complete responses are independent of SQL result order', () => {
  for (let n = 2; n <= 32; n++) {
    const request = keys.slice(0, n),
      expected = rows.slice(0, n);
    for (let i = 0; i < n; i++) {
      const response = expected.slice(i).concat(expected.slice(0, i)).reverse();
      assert.deepEqual(
        ordered(request, response, 2000),
        expected.map((r) => r.v),
      );
      for (const tail of [
        [],
        [rows[n]],
        [response[1]],
        response.slice(0, 2),
        [{ ...response[0], v: null }],
      ])
        assert.throws(() => ordered(request, response.slice(1).concat(tail), 2000));
    }
    assert.throws(() => ordered(request, expected, 33 * n - 1));
  }
});
test('reject invalid requests before SQL and propagate failed reads', async () => {
  let queries = 0;
  const db = {
    query: async ({ values }) => {
      queries++;
      assert.deepEqual(values, [q.space, q.n, rows.slice(0, 3).map((r) => r.key), q.limit]);
      throw Error('offline');
    },
  };
  for (const change of [
    { keys: [] },
    { keys },
    { keys: [keys[0], keys[0]] },
    { keys: ['bad', keys[1]] },
    { limit: 25000000 + 200000 },
    { limit: -2 },
  ])
    await assert.rejects(selectBatch(db, { ...q, ...change }));
  assert.equal(queries, 0);
  await assert.rejects(selectBatch(db, q), /offline/);
  assert.equal(queries, 1);
});
