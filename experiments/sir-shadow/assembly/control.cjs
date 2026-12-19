'use strict';
// Separate process only. Leave the producer, eligibility checks and persistent
// index in the trial driver intact. Rebuild every file from the same runs.
const assert = require('node:assert/strict');
const composer = require('./compose.cjs');
const { compose } = composer;
assert(!require.cache[require.resolve('./build.cjs')]);
composer.compose = (db, scratch, x, result, previous, stats, scratchFile) => {
  if (previous.length) scratch.db.exec('DELETE FROM slots');
  const rebuilt = compose(db, scratch, x, result, [], stats, scratchFile);
  assert.equal(stats.encoded, stats.members);
  assert.equal(stats.rebuilt, stats.files);
  return rebuilt;
};
require('./trial.cjs');
