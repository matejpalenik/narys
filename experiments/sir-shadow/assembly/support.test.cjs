'use strict';
const { test } = require('node:test');
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { Scratch } = require('./scratch.cjs');
const { layout } = require('./layout.cjs');

// The relation in file A supports its target in B with evidence in C.
// Moving only the evidence slot must invalidate A even when B is visited later.
test('a remote evidence slot shift invalidates a relation independent of file order', () => {
  for (const order of [
    ['source', 'target', 'proof'],
    ['proof', 'target', 'source'],
  ]) {
    const s = new Scratch(':memory:');
    try {
      const id = (k) => 'urn:narys:sir:record:' + hash(k);
      const input = (insert) =>
        order.map((k) => ({
          lane: 'members',
          file: s.file(k),
          id: s.store([...(insert && k === 'proof' ? [{ id: id('earlier') }] : []), { id: id(k) }]),
        }));
      const old = layout(s, input(false), [], { recounted: 0 });
      const f = (k) => s.file(k).f;
      for (const entry of old.files) entry.dependencies = new Map();
      for (const [from, to, support] of [
        ['source', 'target', true],
        ['target', 'proof', false],
      ]) {
        old.files[f(from)].dependencies.set(id(to), { ...old.find(id(to)), support });
      }
      const next = layout(s, input(true), old.files, { recounted: 0 });
      assert.equal(next.find(id('target')).i, 0);
      assert.equal(next.find(id('proof')).i, 1);
      assert(next.dirty.has(f('target')));
      assert(next.dirty.has(f('source')), 'stale cross-file support');
    } finally {
      s.close();
    }
  }
});
