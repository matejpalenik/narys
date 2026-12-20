'use strict';
// Preserve only counters, hashes, public input identities and timings.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const [root, dest] = process.argv.slice(2);
const lines = (f) =>
  fs
    .readFileSync(root + '/' + f, 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const publications = [];
for (const id of pins.keys()) {
  const bases = lines('base-' + id + '.jsonl');
  assert.equal(bases.length, 10);
  for (const positive of [false, true]) {
    const jobs = lines((positive ? 'active-' : 'job-') + id + '.jsonl');
    assert.equal(jobs.length, positive ? 1 : 10);
    for (const [n, job] of jobs.entries()) {
      assert.equal(job.n, n);
      assert.equal(Number(job.id), id);
      assert.equal(bases[n].n, n);
      const { revision, snapshot, native } = job;
      const { mode, ordered, readable, prepareMs, writeMs, bytes, retained, newRows, faults } =
        native;
      if (!positive) assert.deepEqual(retained, bases[n].retained);
      publications.push({
        id,
        n,
        positive,
        revision,
        snapshot,
        mode,
        ordered,
        readable,
        prepareMs,
        writeMs,
        bytes,
        retained,
        newRows,
        faults,
        stageMs: positive ? undefined : bases[n].ms,
      });
    }
  }
}
const [{ native }] = lines('reopen.json');
function save(file, rows) {
  fs.writeFileSync(dest + '/' + file, rows.map((r) => JSON.stringify(r) + '\n').join(''), {
    flag: 'wx',
  });
}
save('publications.jsonl', publications);
save('native.json', [native]);
