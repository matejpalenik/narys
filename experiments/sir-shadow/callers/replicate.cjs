'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { replicate } = require('../independent/replication.cjs');

function observations(rows) {
  return rows.map(
    ({ id, n, snapshot, revision, index, full, repeats, unpaged, otherMatches, expected }) => ({
      id,
      n,
      snapshot,
      revision,
      index,
      full,
      unpaged,
      otherMatches,
      expected,
      repeats: repeats.map(({ ms, proofMs, ...facts }) => facts),
    }),
  );
}
function compare(first, second) {
  const original = replicate(first, second);
  const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8').trim();
  const measured = (dir) => observations(read(dir, 'callers.jsonl').split('\n').map(JSON.parse));
  const rows = measured(first);
  assert.equal(rows.length, original.pins);
  assert.deepEqual(rows, measured(second), 'different caller observation');
  const metrics = (dir) => JSON.parse(read(dir, 'callers.json'));
  const { sessions, ...summary } = metrics(second);
  const facts = ({ repositories, sessions, ...other }) => other;
  assert.deepEqual(facts(summary), facts(metrics(first)));
  return {
    original,
    callers: { commits: rows.length, ordered: hash('sha256', JSON.stringify(rows)), sessions },
  };
}
module.exports = { observations, compare };
if (require.main === module)
  console.log(JSON.stringify(compare(...process.argv.slice(2)), null, 2));
