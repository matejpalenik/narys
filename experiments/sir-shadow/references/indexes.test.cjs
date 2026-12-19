'use strict';
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { tickets } = require('./tickets.cjs');
const { tree, successor, pack, candidates } = require('./indexes.cjs');

function stored(job) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'private-directory-'));
  const db = new Blocks(dir, true);
  try {
    db.begin();
    job(db);
    db.commit();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true });
  }
}

test('exclusive windows agree with sorted snapshots after inserts, deletes, moves and overwrites', () => {
  stored((db) => {
    const index = tree(db, 'modules');
    let state = 0x5ca1ab1e;
    const choose = (n) => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % n;
    const id = (i) => 'abab' + hash(String(i)).slice(4);
    const model = new Map(Array.from({ length: 110 }, (_, i) => [id(i), i]));
    const history = [];
    let root = index.build([...model]);
    for (let iteration = 0; iteration < 270; iteration++) {
      const key = id(choose(178)),
        value = choose(5) < 2 ? null : iteration;
      if (value === null) model.delete(key);
      else model.set(key, value);
      root = index.patch(root, key, value);
      assert.equal(index.find(root, key), model.get(key));
      assert.equal(root, index.build([...model]));
      if (!(iteration % 9)) history.push([root, [...model].sort(([a], [b]) => (a < b ? -1 : 1))]);
    }
    for (const [prior, rows] of history.reverse()) {
      let after = '';
      for (let i = 0; i < rows.length;) {
        const width = 1 + choose(24);
        const page = [];
        for (const entry of successor(index, prior, after)) {
          page.push(entry);
          if (page.length === width) break;
        }
        assert.deepEqual(page, rows.slice(i, i + width));
        after = page.at(-1)[0];
        i += page.length;
      }
      assert.deepEqual([...successor(index, prior, after)], []);
      const absent = id(900 + choose(100));
      assert.deepEqual(
        [...successor(index, prior, absent)],
        rows.filter((row) => row[0] > absent),
      );
    }
    assert.throws(
      () =>
        index.build([
          [id(1), 0],
          [id(1), 1],
        ]),
      /duplicate key/,
    );
  });
});

test('same prefix across many point pages retains every slot and enforces a finite budget', () => {
  stored((db) => {
    const rows = Array.from({ length: 2350 }, (_, i) => ({ prefix: i === 0 ? 0 : 42, slot: i }));
    rows.push({ prefix: 0xffffffff, slot: 0xffffffff });
    const desc = pack(db, rows);
    assert(desc.pages);
    const find = (prefix, b = budget({})) => [
      ...candidates(db, desc, prefix.toString(16).padStart(8, '0') + 'f'.repeat(56), b),
    ];
    for (const prefix of [0, 1, 41, 42, 43, 0xfffffffe, 0xffffffff])
      assert.deepEqual(
        find(prefix),
        rows.filter((x) => x.prefix === prefix).map((x) => x.slot),
      );
    assert.throws(() => find(42, budget({ limits: { items: 12 } })), {
      name: 'StructureReadError',
    });
    assert.deepEqual([...candidates(db, pack(db, []), hash('empty'), budget({}))], []);
  });
});

test('authorization domain, cursor and point grammars are separate even with the same key', () => {
  const signer = tickets(randomBytes(32));
  const identity = { workspaceId: 'a', snapshotId: hash('one') };
  const body = { identity, anchor: hash('root'), grant: hash('proof'), legacy: hash('a') };
  const token = signer.seal(body);
  const issuer = signer.bind(signer.verify(identity, token));
  const id = 'urn:narys:sir:association:' + hash('id');
  const point = [1, hash('shard'), hash('key'), id];
  const ref = issuer.reference(point);
  assert.deepEqual(issuer.point(ref), point);
  assert.throws(() => issuer.point(issuer.reference([0, ...point.slice(1)])));
  assert.throws(() => issuer.point(ref + 'A'.repeat(512)));
  assert.throws(() => issuer.resume(ref, 'modules', 3));
  assert.throws(() => tickets(randomBytes(32)).verify(identity, token));
  for (const changed of [
    { grant: hash('proof2') },
    { anchor: hash('b') },
    { identity: { ...identity, workspaceId: 'b' } },
  ]) {
    const second = signer.bind({ ...body, ...changed });
    assert.throws(() => second.point(ref));
    assert.throws(() => second.resume(issuer.cursor('overview', 3, hash('next')), 'overview', 3));
  }
});
