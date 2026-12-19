'use strict';
const { assert } = require('../qualification/reference/baseline/env.cjs');
const { at } = require('../qualification/reference/blocks.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { Split, lanes } = require('./store.cjs');

// Experimental ablation. Use the same planner, checks and scope but
// the old physical archive, original point reader and mixed replay.
function mixed() {
  const slot = (db, vector, i) => at(db, 'members', vector, i);
  const { partitions } = adapt(
    '../declarations/partition.cjs',
    [["const { slot } = require('./store.cjs');", '']],
    { slot },
  );
  const { slice, account } = adapt(
    '../declarations/slice.cjs',
    [["const { slot, selected } = require('./store.cjs');", '']],
    { slot, selected: (v) => v },
  );
  return adapt(
    '../declarations/session.cjs',
    [
      [
        "const { open } = require('./store.cjs');",
        "const { open } = require('../qualification/reference/reader.cjs');",
      ],
      [
        "const { openReplay } = require('./builder.cjs');",
        "const { openReplay } = require('../graph-delta/replay.cjs');",
      ],
      ["\nconst { partitions } = require('./partition.cjs');", ''],
      ["\nconst { slice, account } = require('./slice.cjs');", ''],
      ["'../declarations/builder',", "'../declarations/builder','../declarations/isolate',"],
      ["'private-declarations/1'", "'private-declarations-control/1'"],
      [
        "\n  return require('./export.cjs').exportDraft(...args);",
        "\n  throw Error('measurement only');",
      ],
    ],
    { partitions, slice, account },
  ).Session;
}
const split = process.env.LAYOUT === 'split';
assert(split || process.env.LAYOUT === 'mixed');
assert.equal(process.argv.length, 4, 'no export');
const Session = split ? require('./session.cjs').Session : mixed();

// Count cache misses and bytes for member payloads and any routing rows
// in both stores. Exclude unchanged vector indexes and unrelated blocks.
adapt(
  '../graph-delta/trial.cjs',
  [
    ["const { Session } = require('./session.cjs');", ''],
    [
      'const pages = new Map();',
      `const pages = new Map();
    const io={payloadBytes:0,directoryBytes:0,loaded:0,fetches:0,directories:0};
    const route=Split.prototype.route;
    Split.prototype.route=function(key){
      const start=this.byteReads;
      const result=route.call(this,key);
      io.directoryBytes+=this.byteReads-start;
      if(this.byteReads>start)io.directories++;
      return result;
    };`,
    ],
    [
      'const value = get.call(this, type, key);',
      'const start=this.byteReads;const value=get.call(this,type,key);',
    ],
    [
      "if (type === 'members') pages.set(key, value.length);",
      `
    if(type==='members'||lanes.includes(type)){
      assert.equal(type==='members',!split);
      pages.set(key,value.length);
      if(this.byteReads>start){
        io.fetches++;
        io.loaded+=value.length;
        io.payloadBytes+=this.byteReads-start;
      }
    }`,
    ],
    ['memberBlocks: pages.size,', 'io,memberBlocks: pages.size,'],
    ['Blocks.prototype.get = get;', 'Split.prototype.route=route; Blocks.prototype.get=get;'],
  ],
  { Session, Split, lanes, split },
);
