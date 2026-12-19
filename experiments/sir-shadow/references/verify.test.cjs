'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { checkPin } = require('./verify.cjs');

const read = (file, i = 1) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8').trim().split('\n')[i]);
function example() {
  const parts = ['writes', 'audits', 'visits', 'reads'].map((s) =>
    read('results/check-' + s + '.jsonl'),
  );
  return [
    ...parts,
    read('../replica/results/cases.jsonl'),
    undefined,
    read('results/check-writes.jsonl', 0),
    true,
  ];
}

test('replay evidence cannot drop a binding, a refusal, a budget charge or a retained excerpt', () => {
  checkPin(...example());
  for (const mutate of [
    ([w]) => w.stable.dataBlocks++,
    ([w]) => w.legacy.retained--,
    ([, a]) => (a.root = '0'.repeat(64)),
    ([, a]) => a.associations--,
    ([, , v]) => (v.snapshotId = 'stale'),
    ([, , , r]) => (r.reopened = false),
    ([, , , r]) => r.legacy.refused--,
    ([, , , r]) => r.passes.pop(),
    ([, , , r]) => (r.passes[1].pages.max.statements = 401),
    ([, , , r]) => r.passes[1].verified--,
    ([, , , r]) => r.passes[1].modules--,
    ([, , , r]) => (r.passes[0].queries.max.items = -1),
    ([, , , r]) => (r.passes[0].order = 'a'.repeat(64)),
    ([, , , r]) => r.faults.pop(),
  ]) {
    const sample = example();
    mutate(sample);
    assert.throws(() => checkPin(...sample), { name: 'AssertionError' });
  }
});
