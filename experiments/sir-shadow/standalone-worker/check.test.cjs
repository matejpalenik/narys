'use strict';
// A damaged proof must fail semantically even without the file checksums.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const results = process.env.REHEARSAL_RESULTS ?? path.join(__dirname, 'results');
function read(name) {
  return fs.readFileSync(path.join(results, name), 'utf8').trim().split('\n').map(JSON.parse);
}
function probe(t, change) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'independent-publication-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [checks] = read('checks.json'),
    rows = read('snapshots.jsonl');
  const jobs = read('publications.jsonl');
  change(checks, jobs, rows);
  // Repair the outer commitment to exercise the content checks themselves.
  checks.preRestart = require('node:crypto').hash('sha256', JSON.stringify(jobs));
  fs.writeFileSync(
    path.join(root, 'publications.jsonl'),
    jobs.map((x) => JSON.stringify(x)).join('\n'),
  );
  fs.writeFileSync(path.join(root, 'checks.json'), JSON.stringify(checks));
  fs.writeFileSync(
    path.join(root, 'snapshots.jsonl'),
    rows.map((x) => JSON.stringify(x)).join('\n'),
  );
  const r = spawnSync(process.execPath, [path.join(__dirname, 'check.cjs'), root], {
    encoding: 'utf8',
  });
  assert.ifError(r.error);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /AssertionError/);
}
test('successful control writes invalidate the trial', (t) => probe(t, (q) => q.after.writes++));
test('an unchecked insert permission invalidates the trial', (t) =>
  probe(t, (q) => q.published.insertsDenied--));
test('the published head cannot replace a missing delivery', (t) =>
  probe(t, (q) => q.after.deliveries--));
test('repeated publications cannot cover a missing job', (t) =>
  probe(t, (_, jobs) => {
    jobs[1] = jobs[0];
  }));
test('a different job descriptor is rejected', (t) =>
  probe(t, (_, jobs) => {
    jobs[0].tested.descriptor = jobs[1].tested.descriptor;
  }));
test('a changed artifact fails even if the two stores agree', (t) =>
  probe(t, (_, jobs) => {
    for (const arm of ['tested', 'reference']) jobs[0][arm].artifacts[0][0] = 'f'.repeat(64);
  }));
test('a lost retained excerpt fails qualification', (t) =>
  probe(t, (_, jobs) => jobs[0].excerpts.count--));
test('a stale lease must fail', (t) =>
  probe(t, (_, jobs) => {
    jobs[0].faults.stale = false;
  }));
test('an incomplete invalidation fails qualification', (t) =>
  probe(t, (q) => q.recovery[0].invalidation[0][1]--));
test('a substituted projection must fail', (t) =>
  probe(t, (_, jobs, rows) => {
    rows[0].worker.shadow.result = rows[1].worker.shadow.result;
  }));
test('a missing index allocation is rejected', (t) =>
  probe(t, (q) => {
    delete q.storage.shadow.allocations.bases;
  }));
test('an inherited delivery in the empty catalog invalidates the run', (t) =>
  probe(t, (q) => {
    q.initial.headers++;
    q.initial.deliveries++;
    q.initial.completed++;
  }));
test('a base withdrawn during a read must discard the result', (t) =>
  probe(t, (q) => {
    q.recovery[0].interruptedRead = false;
  }));
test('a missing artifact pointer changes the inventory', (t) =>
  probe(t, (q) => {
    q.storage.shadow.artifacts.files--;
  }));
