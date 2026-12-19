'use strict';
const assert = require('node:assert/strict');
const { Scratch } = require('../assembly/scratch.cjs');

// One live generation. Keep the complete 32-byte key, owner, ordinal,
// bucket link and owner link. Index zero is the end of a chain. A released
// entry uses its bucket link as the next free slot.
const width = 32;
const maxDepth = 32;
function positions(stage, capacity = 1 << 19) {
  assert(Number.isSafeInteger(capacity) && capacity >= 0 && capacity <= 1 << 19);
  const { loc, register, remove } = stage;
  const keys = Buffer.alloc((capacity + 1) * width);
  const words = () => new Uint32Array(capacity + 1);
  const owner = words(),
    ordinal = words(),
    next = words(),
    sibling = words();
  const head = words(),
    spilled = new Uint8Array(head.length);
  const first = new Map();
  let end = 0,
    free = 0,
    resident = 0,
    overflow = 0;
  let operations = 0,
    sql = 0,
    writes = 0,
    depth = 0;
  function bucket(key) {
    assert(Buffer.isBuffer(key) && key.length === width);
    return key.readUInt32LE(0) % head.length;
  }
  function find(key, b) {
    depth = 0;
    for (let n = head[b]; n; n = next[n]) {
      depth++;
      if (keys.compare(key, 0, width, n * width, (n + 1) * width) === 0) return n;
    }
    return 0;
  }
  function lookup(key, b) {
    if (!overflow || !spilled[b]) return undefined;
    sql++;
    return loc.get(key);
  }
  function get(key) {
    operations++;
    const b = bucket(key);
    const n = find(key, b);
    return n ? { f: owner[n], i: ordinal[n] } : lookup(key, b);
  }
  function add(key, f, i) {
    operations++;
    const b = bucket(key);
    assert(!find(key, b) && !lookup(key, b), 'duplicate record position');
    if ((!free && end === capacity) || depth >= maxDepth || f >>> 0 !== f || i >>> 0 !== i) {
      sql++;
      writes++;
      register.run(key, f, i);
      spilled[b] = 1;
      overflow++;
      return;
    }
    const n = free || ++end;
    if (free) free = next[n];
    key.copy(keys, n * width);
    owner[n] = f;
    ordinal[n] = i;
    next[n] = head[b];
    head[b] = n;
    sibling[n] = first.get(f) ?? 0;
    first.set(f, n);
    resident++;
  }
  function drop(f) {
    operations++;
    if (overflow) {
      sql++;
      overflow -= remove.run(f).changes;
    }
    for (let n = first.get(f); n; n = sibling[n]) {
      const b = keys.readUInt32LE(n * width) % head.length;
      let prior = 0;
      for (let j = head[b]; j !== n; j = next[j]) {
        assert(j, 'missing record position');
        prior = j;
      }
      if (prior) next[prior] = next[n];
      else head[b] = next[n];
      next[n] = free;
      free = n;
      resident--;
    }
    first.delete(f);
  }
  stage.loc = { get };
  stage.register = { run: add };
  stage.remove = { run: drop };
  return () => {
    const metrics = { operations, sql, writes, resident, overflow, capacity };
    operations = sql = writes = 0;
    return metrics;
  };
}

class ReplayScratch extends Scratch {
  report = positions(this);
}
module.exports = { ReplayScratch, positions };
