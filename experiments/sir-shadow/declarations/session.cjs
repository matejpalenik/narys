'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { open } = require('./store.cjs');
const { openReplay } = require('./builder.cjs');
const { partitions } = require('./partition.cjs');
const { slice, account } = require('./slice.cjs');

const { check } = adapt(
  '../graph-delta/check.cjs',
  [
    ["const { openReplay } = require('./replay.cjs');", ''],
    ["const { partitions } = require('./partition.cjs');", ''],
    ["const { slice, account } = require('./slice.cjs');", ''],
  ],
  { openReplay, partitions, slice, account },
);

// Extend the predecessor's private code binding. Keep its original
// immutable-generation, access, failure and export gates in effect.
function bind(file, edits, vars) {
  return adapt(
    file,
    [
      ["const { open } = require('../qualification/reference/reader.cjs');", ''],
      ...edits,
      [
        "'../graph-delta/session',",
        "'../graph-delta/session','../declarations/session','../declarations/export','../declarations/store','../declarations/partition','../declarations/slice','../declarations/builder',",
      ],
      ["'private-graph-delta/1'", "'private-declarations/1'"],
    ],
    { ...vars, open },
  );
}
function exportDraft(...args) {
  return require('./export.cjs').exportDraft(...args);
}
module.exports = adapt(
  '../graph-delta/session.cjs',
  [
    ["const { adapt } = require('../receipts/adapter.cjs');", ''],
    ["const { check } = require('./check.cjs');", ''],
    [
      "function exportDraft(...args) {\n  return require('./export.cjs').exportDraft(...args);\n}",
      '',
    ],
  ],
  { adapt: bind, check, exportDraft },
);
