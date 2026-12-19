'use strict';
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { Scratch } = require('../assembly/scratch.cjs');
const { positions } = require('./positions.cjs');

const capacity = 4096,
  owners = 64;
function probe(factor) {
  const n = capacity * factor;
  const keys = Array.from({ length: n }, (_, i) => hash('sha256', 'position/' + i, 'buffer'));
  const sql = new Scratch(':memory:');
  const shadow = new Scratch(':memory:');
  const report = positions(shadow, capacity);
  const rows = [];
  let statements = 0;
  function finish(stage, live) {
    const c = report();
    assert.equal(c.operations, statements);
    assert.equal(c.resident + c.overflow, live);
    const count = (x) => x.db.prepare('select count(*) n from slots').get().n;
    assert.equal(count(sql), live);
    assert.equal(count(shadow), c.overflow);
    rows.push({
      factor,
      stage,
      reference: statements,
      sql: c.sql,
      writes: c.writes,
      resident: c.resident,
      overflow: c.overflow,
      regression: c.sql > statements,
    });
    statements = 0;
  }
  function insert(replace) {
    for (const [i, key] of keys.entries()) {
      const f = i % owners;
      if (replace && f % 2) continue;
      const slot = Math.floor(i / owners) + (replace ? n : 0);
      sql.register.run(key, f, slot);
      statements++;
      shadow.register.run(key, f, slot);
    }
    finish(replace ? 'reinsert' : 'insert', n);
  }
  function compare(stage, live) {
    for (const k of keys) {
      const a = sql.loc.get(k),
        b = shadow.loc.get(k);
      statements++;
      assert.deepEqual(b && { ...b }, a && { ...a });
    }
    finish(stage, live);
  }
  try {
    insert(false);
    compare('read', n);
    for (let i = 0; i < owners; i += 2) {
      sql.remove.run(i);
      statements++;
      shadow.remove.run(i);
    }
    finish('drop', n / 2);
    compare('after drop', n / 2);
    insert(true);
    compare('after reinsert', n);
    return rows;
  } finally {
    sql.close();
    shadow.close();
  }
}

for (const factor of [1, 2, 8]) {
  const rows = probe(factor);
  assert.deepEqual(rows, probe(factor));
  for (const row of rows) console.log(JSON.stringify(row));
}
