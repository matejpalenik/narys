'use strict';
const { verify } = require('node:crypto');
const { isDeepStrictEqual: same } = require('node:util');
const assert = require('node:assert/strict');

// Many local assertions share exactly the same supports. Intern only
// identical ordered supports, including contexts, runs and evidence IDs.
function pack(p) {
  const slots = new Map(),
    supports = [];
  const facts = p.facts.map(({ supports: list, ...record }) => {
    const bytes = JSON.stringify(list);
    if (!slots.has(bytes)) slots.set(bytes, supports.push(list) - 1);
    return { ...record, slot: slots.get(bytes) };
  });
  return { ...p, facts, supports };
}

function unpack({ facts, supports, ...p }) {
  return {
    ...p,
    facts: facts.map(({ slot, ...record }) => {
      assert(Number.isSafeInteger(slot) && slot >= 0 && slot < supports.length);
      return { ...record, supports: supports[slot] };
    }),
  };
}

function checked(key, row, target, space) {
  assert(verify(null, Buffer.from(row.body), key, row.signature), 'untrusted supplement');
  const p = JSON.parse(row.body);
  assert.equal(p.version, 1);
  assert.equal(p.space, space);
  assert.equal(p.workspace, target.seal.workspaceId);
  assert.equal(p.snapshot, target.seal.snapshotId);
  assert(same(p.target, target), 'stale worker binding');
  return unpack(p);
}
module.exports = { checked, pack, unpack };
