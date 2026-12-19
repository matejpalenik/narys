'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { at } = require('../qualification/reference/blocks.cjs');

// The existing vector already holds every slot in producer order.
// Reuse the declaration closure without a lane directory or a second layout.
const slot = (db, vector, i) => at(db, 'members', vector, i);
const { partitions, select, moduleCount } = adapt(
  '../declarations/partition.cjs',
  [["const { slot } = require('./store.cjs');", '']],
  { slot },
);
const { slice, account } = adapt(
  '../declarations/slice.cjs',
  [["const { slot, selected } = require('./store.cjs');", '']],
  { slot, selected: (vector) => vector },
);
const { check } = adapt(
  '../graph-delta/check.cjs',
  [
    ["const { partitions } = require('./partition.cjs');", ''],
    ["const { slice, account } = require('./slice.cjs');", ''],
  ],
  { partitions, slice, account },
);

// Retain the original read, independent replay, sealed export and authority
// gates. Bind this composition and the exact declaration rules to its release.
const { Session } = adapt(
  '../graph-delta/session.cjs',
  [
    ["const { check } = require('./check.cjs');", ''],
    [
      "'../graph-delta/session',",
      "'../graph-delta/session','../declarations/partition','../declarations/slice','../declaration-validation/session',",
    ],
    ["'private-graph-delta/1'", "'private-compact-declarations/1'"],
  ],
  { check },
);
module.exports = { Session, select, moduleCount };
