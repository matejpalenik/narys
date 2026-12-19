'use strict';
const assert = require('node:assert/strict');
const { adapt } = require('../receipts/adapter.cjs');
const { Scratch } = require('../assembly/scratch.cjs');

// Isolate one change to the measured table. INSERT already enforces
// uniqueness in SQLite. An in-memory insertion must still probe both.
const { positions } = adapt('../replay-cost/positions.cjs', [
  ['!find(key, b) && !lookup(key, b)', '!find(key, b)'],
  [
    'const n = free || ++end;',
    "assert(!lookup(key, b), 'duplicate record position'); const n = free || ++end;",
  ],
]);

const stage = new Scratch(':memory:');
try {
  const report = positions(stage, 1);
  const a = Buffer.alloc(32),
    b = Buffer.alloc(32, 1);
  stage.register.run(a, 0, 9);
  stage.register.run(b, 1, 7);
  assert.throws(() => stage.register.run(a, 2, 1), /duplicate/);
  assert.throws(() => stage.register.run(b, 2, 1), /UNIQUE constraint failed/);
  stage.remove.run(0);
  assert.throws(() => stage.register.run(b, 2, 1), /duplicate/);
  assert.deepEqual({ ...stage.loc.get(b) }, { f: 1, i: 7 });
  stage.remove.run(1);
  assert.equal(stage.loc.get(b), undefined);
  stage.register.run(b, 2, 1);
  assert.deepEqual(stage.loc.get(b), { f: 2, i: 1 });
  assert.equal(report().overflow, 0);
} finally {
  stage.close();
}

adapt(
  '../replay-cost/pressure.cjs',
  [
    ["const { positions } = require('./positions.cjs');", ''],
    [
      'assert.equal(c.operations, statements);',
      'assert.equal(c.operations, statements); assert(c.sql<=statements);',
    ],
  ],
  { positions },
);
