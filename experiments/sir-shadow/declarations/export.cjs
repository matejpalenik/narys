'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { open } = require('./store.cjs');

// The full consumer always reassembles and checks the logical pages.
module.exports = adapt(
  '../graph-delta/export.cjs',
  [["const { adapt } = require('../receipts/adapter.cjs');", '']],
  {
    adapt: (file, edits) =>
      adapt(
        file,
        [["const { open } = require('../qualification/reference/reader.cjs');", ''], ...edits],
        { open },
      ),
  },
);
