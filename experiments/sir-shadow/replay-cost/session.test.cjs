'use strict';
const { test } = require('node:test');
const { app, assert, fs, path } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { Scratch } = require('../assembly/scratch.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { ProofBlocks } = require('./blocks.cjs');
const { positions } = require('./positions.cjs');
const fc = app('fast-check');

// Change only the verified session in all predecessor controls.
adapt('../declaration-validation/session.test.cjs', [
  [
    "const { Session, select, moduleCount } = require('./session.cjs');",
    "const { Session, select, moduleCount } = require('../replay-cost/session.cjs');",
  ],
]);

function address(id, bucket = 0) {
  const key = Buffer.alloc(32);
  key.writeUInt32LE(bucket);
  key.writeUInt32LE(id, 28);
  return key;
}
test('position insert, drop, reinsert and lookup agree with an independent model under collisions and spills', () => {
  const number = fc.integer({ min: 0, max: 35 });
  const owner = fc.integer({ min: 0, max: 5 });
  const ops = fc.array(
    fc.tuple(fc.constantFrom('get', 'add', 'drop', 'add'), number, owner, fc.nat()),
    { minLength: 40, maxLength: 130 },
  );
  fc.assert(
    fc.property(fc.constantFrom(0, 1, 7, 48), ops, (capacity, steps) => {
      const stage = new Scratch(':memory:');
      try {
        const report = positions(stage, capacity);
        const live = new Map();
        const key = (id) => address(id, id % 3);
        for (const [op, id, f, i] of steps) {
          if (op === 'drop') {
            stage.remove.run(f);
            for (const [k, v] of live) if (v.f === f) live.delete(k);
          }
          if (op === 'add') {
            if (live.has(id)) assert.throws(() => stage.register.run(key(id), f, i), /duplicate/);
            else {
              stage.register.run(key(id), f, i);
              live.set(id, { f, i });
            }
          }
          const found = stage.loc.get(key(id));
          assert.deepEqual(found && { ...found }, live.get(id));
        }
        for (let id = 0; id <= 35; id++) {
          const found = stage.loc.get(key(id));
          assert.deepEqual(found && { ...found }, live.get(id));
        }
        const m = report();
        assert(m.resident <= capacity);
        assert.equal(m.resident + m.overflow, live.size);
        assert.equal(m.overflow, stage.db.prepare('select count(*) n from slots').get().n);
      } finally {
        stage.close();
      }
    }),
    { seed: 218401, numRuns: 250 },
  );
});

test('long chains spill, repeated reads keep exact ordinals and freed slots cannot shadow SQL keys', () => {
  const stage = new Scratch(':memory:');
  try {
    const report = positions(stage, 64);
    for (let i = 0; i < 36; i++) stage.register.run(address(i), i, i);
    assert.equal(report().overflow, 4);
    stage.remove.run(3);
    assert.throws(() => stage.register.run(address(33), 37, 38), /duplicate/);
    stage.register.run(address(3), 9, 0xffffffff);
    stage.register.run(address(70, 1), 2 ** 32, 1);
    stage.register.run(address(71, 2), 1, 2 ** 32);
    assert.equal(report().overflow, 6);
    for (let i = 0; i < 1000; i++) {
      assert.equal(stage.loc.get(address(3)).i, 0xffffffff);
      assert.equal(stage.loc.get(address(33)).i, 33);
    }
    assert.equal(stage.loc.get(address(70, 1)).f, 2 ** 32);
    assert.equal(stage.loc.get(address(71, 2)).i, 2 ** 32);
    stage.remove.run(2 ** 32);
    assert.equal(stage.loc.get(address(70, 1)), undefined);
    assert.throws(() => stage.loc.get(Buffer.alloc(31)));
  } finally {
    stage.close();
  }
});

function store(t, write) {
  const root = fs.mkdtempSync(path.join(process.env.OUTPUT, 'markers-'));
  const archive = path.join(root, 'archive'),
    journal = path.join(root, 'journal');
  fs.mkdirSync(archive);
  fs.mkdirSync(journal);
  const writer = new Blocks(archive, true);
  let keys;
  try {
    keys = write(writer);
  } finally {
    writer.close();
  }
  const source = new Blocks(archive);
  let proof;
  function reopen() {
    proof?.close();
    proof = new ProofBlocks(journal, true, source);
    proof.begin();
    return proof;
  }
  t.after(() => {
    proof?.close();
    source.close();
    fs.rmSync(root, { recursive: true });
  });
  return { keys, proof: reopen(), reopen };
}
test('only independently derived addresses survive reopen and private rows hold zero payload bytes', (t) => {
  const {
    keys: [key, foreign],
    proof,
    reopen,
  } = store(t, (db) => [db.put('members', [1]), db.put('members', [2])]);
  assert.throws(() => proof.get('members', key), /unearned/);
  assert.equal(proof.put('members', [1]), key);
  assert.equal(proof.put('members', [1]), key);
  assert.equal(proof.confirmed, 1);
  assert.equal(proof.counts.members.checked, 2);
  assert.throws(() => proof.get('members', foreign), /unearned/);
  assert.deepEqual(proof.get('members', key), [1]);
  assert.throws(() => proof.get('file', key), /wrong block type/);
  assert.deepEqual(
    { ...proof.db.prepare('SELECT length(k) n,length(v) bytes FROM blocks').get() },
    { n: 32, bytes: 0 },
  );
  proof.commit();
  const next = reopen();
  assert.throws(() => next.get('members', foreign), /unearned/);
  assert.deepEqual(next.get('members', key), [1]);
  assert.equal(next.put('members', [1]), key);
  assert.equal(next.confirmed, 0);
});
test('a missing terminal page fails during derivation and rolls back its marker', (t) => {
  const { proof, reopen } = store(t, (db) => db.put('file', [6]));
  assert.throws(() => proof.put('members', [6]), /missing members/);
  assert.equal(proof.confirmed, 0);
  assert.equal(reopen().db.prepare('SELECT count(*) n from blocks').get().n, 0);
});
test('a valid compressed substitute at an expected address fails before any root comparison', (t) => {
  const { proof } = store(t, (db) => {
    const a = db.put('members', [1]),
      b = db.put('members', [2]);
    db.db
      .prepare('UPDATE blocks SET v=(SELECT v FROM blocks WHERE k=?) WHERE k=?')
      .run(Buffer.from(b, 'hex'), Buffer.from(a, 'hex'));
  });
  assert.throws(() => proof.put('members', [1]), /damaged members/);
  assert.equal(proof.confirmed, 0);
});
