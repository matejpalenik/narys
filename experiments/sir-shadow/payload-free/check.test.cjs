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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'read-isolation-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [checks] = read('checks.json'),
    rows = read('snapshots.jsonl');
  change(checks, rows);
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
test('fewer effective permission denials fail qualification', (t) =>
  probe(t, (q) => q.after.denied--));
test('a stale projection result fails qualification', (t) =>
  probe(t, (_, rows) => {
    rows[0].worker.shadow.result = rows[1].worker.shadow.result;
  }));
test('a changed excerpt proof fails qualification', (t) =>
  probe(t, (_, rows) => {
    rows[0].inventory.workers[0].proof.digest = '0'.repeat(64);
  }));
test('a truncated caller walk fails qualification', (t) =>
  probe(t, (_, rows) => {
    rows.find((x) => x.window).window.pages--;
  }));
test('a missing history fails qualification', (t) => probe(t, (_, rows) => rows.pop()));
test('a successful conflicting update fails qualification', (t) =>
  probe(t, (q) => {
    q.activation[0].concurrentBlocked = false;
  }));
