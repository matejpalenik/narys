'use strict';
// Pair independent processes after both have closed. The web processes
// only see their own HTTP measurements and the historical request schedule.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const { compare } = require('../integration/compare.cjs');
const root = process.env.OUTPUT;
const read = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
const base = __dirname + '/../native-worker/results/';
const prior = read(base + 'pins.jsonl'),
  controls = read(base + 'controls.jsonl');
const tally = {};
function validate(row, id, index) {
  const worker = index >= 10,
    positive = index === 20,
    n = index % 10;
  const control = prior[id * 10 + n],
    reference = (positive ? controls[id].positive : worker ? control.worker : control.structural)
      .app;
  assert.deepEqual(
    [row.id, row.n, row.worker, row.positive, row.revision, row.snapshot],
    [String(id), n, worker, positive, control.revision, reference.snapshot],
  );
  const data = row.observed;
  for (const k of ['current', 'stale', 'http', 'live']) assert.deepEqual(data[k], reference[k], k);
  if (worker && !positive) assert.deepEqual(data.gap, reference.gaps[0]);
  assert.equal(data.entries.length, reference.questions.length);
  return reference;
}
const staged = [];
for (const id of pins.keys()) {
  const stream = (k) => read(root + '/' + k + '/measured-' + id + '.jsonl');
  const primary = stream('primary'),
    shadow = stream('shadow');
  assert.equal(primary.length, 21);
  assert.equal(shadow.length, 21);
  for (const [index, left] of primary.entries()) {
    const right = shadow[index];
    const expected = validate(left, id, index);
    validate(right, id, index);
    const paired = compare(left.observed.entries, right.observed.entries);
    for (const [i, { status, label }] of paired.entries()) {
      const q = expected.questions[i];
      assert.equal(label, q[0]);
      assert(['exact', 'set-equal', 'unserved'].includes(status), label + ' ' + status);
      assert.equal(status === 'unserved', q[1] === 'unserved');
      const a = left.observed.entries[i],
        b = right.observed.entries[i];
      for (const [item, offset] of [
        [a, 2],
        [b, 7],
      ]) {
        assert.equal(item.error ?? item.status, q[offset]);
        if (status !== 'unserved') {
          if (['records', 'provenance'].includes(label)) assert.equal(item.semantic, q[offset + 2]);
          else assert.equal(item.hash, q[offset + 1]);
        }
      }
      if (status === 'unserved') {
        assert.equal(label, 'callers');
        for (const entry of [left, right]) {
          assert.equal(entry.limit.result, 'reader-limit');
          assert.equal(entry.limit.separate, true);
        }
      }
      tally[status] = (tally[status] ?? 0) + 1;
    }
  }
  for (const [arm, rows] of Object.entries({ primary, shadow })) {
    const items = rows
      .filter((x) => x.worker && !x.positive)
      .map(({ n, revision, snapshot, observed }) => ({
        n,
        revision,
        snapshot,
        worker: true,
        [arm]: { http: observed.http, entries: observed.entries },
      }));
    staged.push([root + '/' + arm + '/paired-' + id + '.jsonl', items]);
  }
}
for (const [file, items] of staged)
  fs.writeFileSync(file, items.map((x) => JSON.stringify(x) + '\n').join(''), { flag: 'wx' });
console.log(JSON.stringify(tally));
