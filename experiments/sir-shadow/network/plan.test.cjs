'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { session } = require('./plan.cjs');
const { Blocks, at, vector } = require('../qualification/reference/blocks.cjs');
const { Tree, hex } = require('../qualification/reference/baseline/store.cjs');
const { salt } = require('../qualification/reference/directory.cjs');
const { budget } = require('../qualification/reference/requests.cjs');

function setup(t, transform = (rows) => rows, limits = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'block-sets-'));
  const archive = new Blocks(dir, true);
  t.after(() => {
    archive.close();
    fs.rmSync(dir, { recursive: true });
  });
  archive.begin();
  const ids = Array.from({ length: 170 }, (_, i) => hex('file-' + i));
  const files = new Tree(archive, 'files').build(
    ids.map((s, i) => [
      s,
      archive.put('file', { members: vector(archive, 'members', [{ s, i }]) }),
    ]),
  );
  const root = archive.put('manifest', { files });
  const pin = { space: 'test', n: 5, root, indexRoot: archive.put(salt, { content: root, files }) };
  archive.commit();
  const widths = [];
  const lookup = { get: (key) => archive.lookup.get(key) };
  const db = {
    cache: new Map(),
    decoded: 0,
    weight: 0,
    reads: 0,
    byteReads: 0,
    get: Blocks.prototype.get,
    lookup,
  };
  const port = {
    many(p, aux, keys, limit) {
      assert.equal(p, pin);
      assert.equal(aux, false);
      assert(limit <= 24 * 1024 * 1024);
      widths.push(keys.length);
      assert(keys.length >= 2 && keys.length <= 32);
      const rows = keys.map((k) => {
        const key = Buffer.from(k, 'hex');
        return { key, ...lookup.get(key) };
      });
      return transform(rows.reverse());
    },
  };
  const c = budget({ limits });
  const batch = session(port, pin, c);
  batch.attach({}, true);
  batch.attach(db, false);
  return { pin, db, batch, c, ids, widths, files };
}

test('discovery is bounded, deduplicated and leaves every later citation accessible', (t) => {
  const { db, batch, c, ids, widths, files } = setup(t);
  batch.prime(db);
  const refs = ids.map((s) => ({ s, i: 0 }));
  batch.evidence(ids[0] + ':0', refs);
  assert.equal(Math.max(...widths), 32);
  assert.equal(c.metrics().statements, widths.length);
  assert.equal(
    c.metrics().rows,
    widths.reduce((x, y) => x + y),
  );
  const reads = db.reads;
  batch.evidence(ids[0] + ':0', refs.slice(0, 40).reverse().concat(refs.slice(10, 30)));
  assert.equal(db.reads, reads);
  const tree = new Tree(db, 'files');
  for (const [i, s] of ids.entries()) {
    const file = db.get('file', tree.find(files, s));
    assert.deepEqual(at(db, 'members', file.members, 0), { s, i });
    if (i === 127) assert.equal(db.reads, reads);
  }
  assert(db.reads > reads);
});

test('missing, corrupt, swapped or incorrectly typed roots fail closed with no scalar retry', (t) => {
  for (const mutate of [
    (rows) => rows.slice(1),
    (rows) => rows.map((r) => ({ ...r, v: Buffer.from('bad') })),
    (rows) => rows.map((r, i) => ({ ...r, v: rows[1 - i].v })),
    () => {
      throw Error('offline');
    },
  ]) {
    const { db, batch, widths } = setup(t, mutate);
    const original = db.lookup.get;
    assert.throws(() => batch.prime(db));
    assert.equal(db.lookup.get, original);
    assert.equal(db.cache.size, 0);
    assert.deepEqual(widths, [2]);
  }
  const { db, batch, pin } = setup(t);
  [pin.root, pin.indexRoot] = [pin.indexRoot, pin.root];
  assert.throws(() => batch.prime(db), /wrong block type/);
});

test('insufficient row or statement capacity refuses a set before issuing SQL', (t) => {
  for (const limits of [{ rows: 1 }, { statements: 1 }]) {
    const { db, batch, c, widths } = setup(t, undefined, limits);
    if (limits.statements) c.charge('statements', 1);
    assert.throws(() => batch.prime(db), /reader-limit/);
    assert.equal(widths.length, 0);
  }
});
