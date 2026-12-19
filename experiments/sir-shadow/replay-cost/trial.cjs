'use strict';
require('../receipts/adapter.cjs').adapt('../declaration-validation/trial.cjs', [
  [
    "VERIFIER === 'control' ? require('../graph-delta/session.cjs') : require('./session.cjs');",
    "VERIFIER === 'control' ? require('./session.cjs') : require('../replay-cost/session.cjs');",
  ],
]);
