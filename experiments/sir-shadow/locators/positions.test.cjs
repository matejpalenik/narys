'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { ranges, translate } = require('./positions.cjs');

function sample(seed) {
  let x = seed;
  const next = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const parts = Array.from({ length: seed === 1 ? 260 : 5 + (next() % 50) }, (_, i) => ({
    shard: hash('source/' + i),
    n: [1, 2, 127, 128, 129, 256, 257][next() % 7],
  }));
  const expected = [],
    rows = [],
    pos = [],
    holes = [];
  let slot = 0;
  while (true) {
    let found = false;
    for (const p of parts) {
      if (p.n <= slot) continue;
      found = true;
      if (!slot) {
        while (expected.length % 128) {
          holes.push(expected.length);
          expected.push(null);
        }
        p.base = expected.length;
        for (let j = 0; j < p.n; j++) expected.push([p.shard, j]);
      }
      rows.push({ lane: 0, shard: p.shard, slot });
      pos.push(p.base + slot);
      if (next() % 4 === 0) rows.push({ lane: 1 });
    }
    if (!found) break;
    slot++;
  }
  return { rows, pos, holes, expected };
}

test('interleaved shards, padding and page boundaries survive a cold reopen', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const dir = fs.mkdtempSync(process.env.S + '/intervals-');
    const { rows, pos, expected, holes } = sample(seed);
    const writer = new Blocks(dir, true);
    const { root } = ranges(writer, rows, pos);
    assert.deepEqual(ranges(writer, rows, pos).root, root);
    const displaced = pos.slice();
    displaced[0]++;
    assert.throws(() => ranges(writer, rows, displaced));
    assert.throws(() => ranges(writer, rows, pos.slice(1)));
    assert.throws(() => ranges(writer, rows.slice(1), pos));
    assert.throws(() => ranges(writer, [rows[0], ...rows], pos));
    writer.close();
    const db = new Blocks(dir);
    try {
      let control = budget({});
      for (let i = 0; i < expected.length; i++) {
        if (i % 1024 === 0) control = budget({});
        if (expected[i]) assert.deepEqual(translate(db, root, i, control), expected[i]);
      }
      for (const i of [
        -1,
        0.5,
        null,
        NaN,
        Number.MAX_SAFE_INTEGER,
        expected.length,
        ...holes.slice(0, 40),
      ])
        assert.throws(() => translate(db, root, i, control), /position/);
    } finally {
      db.close();
    }
  }
});
