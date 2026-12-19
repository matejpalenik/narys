'use strict';
const { path } = require('../qualification/reference/baseline/env.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { Split } = require('./store.cjs');

const { Builder } = adapt(
  '../assembly/build.cjs',
  [
    ["const { Blocks } = require('../qualification/reference/blocks.cjs');", ''],
    [
      "payloadBytes: sum(db, 'bytes'),",
      "payloadBytes: sum(db, 'bytes'), stripes:db.stripes, directories:db.counts.members?.added??0,",
    ],
  ],
  { Blocks: Split, __dirname: path.dirname(require.resolve('../assembly/build.cjs')) },
);

// Independent replay uses a disjoint split store. Its inserted keys
// remain the logical keys checked by the original verifier.
const { openReplay } = adapt(
  '../graph-delta/replay.cjs',
  [['class Tracked extends Blocks {', 'class Tracked extends Split {']],
  { Split },
);
module.exports = { Builder, openReplay };
