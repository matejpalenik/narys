'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { openReplay } = require('./replay.cjs');
const boundary = `["const { partitions } = require('./partition.cjs');", ''],`;
module.exports = adapt(
  '../declaration-validation/session.cjs',
  [
    [boundary, `["const { openReplay } = require('./replay.cjs');", ''],\n` + boundary],
    ['{ partitions, slice, account },', '{ openReplay, partitions, slice, account },'],
    [
      "'../declaration-validation/session',",
      "'../declaration-validation/session','../replay-cost/session','../replay-cost/replay','../replay-cost/blocks','../replay-cost/positions',",
    ],
    ["'private-compact-declarations/1'", "'private-verified-replay/1'"],
  ],
  { openReplay },
);
