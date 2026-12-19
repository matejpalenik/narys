'use strict';
const { assert } = require('../qualification/reference/baseline/env.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { VERIFIER } = process.env;
assert(['candidate', 'control'].includes(VERIFIER));
const { Session } =
  VERIFIER === 'control' ? require('../graph-delta/session.cjs') : require('./session.cjs');

// Identical instrumentation on both arms. Distinguish the immutable input
// from independent replay. Slot counts measure unique pages across both,
// while fetch counts and compressed bytes include repeated cache misses.
function counters() {
  return { payloadBytes: 0, loaded: 0, fetches: 0 };
}
function record(io, size, bytes) {
  io.loaded += size;
  io.payloadBytes += bytes;
  io.fetches++;
}
adapt(
  '../graph-delta/trial.cjs',
  [
    ["const { Session } = require('./session.cjs');", ''],
    [
      'const pages = new Map();',
      'const pages = new Map(), io = counters(), archive = counters(), replay = counters();',
    ],
    [
      'const value = get.call(this, type, key);',
      'const start = this.byteReads; const value = get.call(this, type, key);',
    ],
    [
      "if (type === 'members') pages.set(key, value.length);",
      `if (type === 'members') {
        pages.set(key, value.length);
        const bytes = this.byteReads - start;
        if (bytes > 0) {
          record(io, value.length, bytes);
          record(this.dir === process.argv[2] ? archive : replay, value.length, bytes);
        }
      }`,
    ],
    [
      'memberBlocks: pages.size,',
      'verifier: VERIFIER, io, archive, replay, memberBlocks: pages.size,',
    ],
    [
      "['./export.cjs', '../qualification/reference/reduce.cjs']",
      "['./export.cjs', '../qualification/reference/reduce.cjs', '../declarations/store.cjs', '../declarations/builder.cjs']",
    ],
    [
      "'export module loaded during verification'",
      "'export or split layout loaded during verification'",
    ],
  ],
  { Session, VERIFIER, counters, record },
);
