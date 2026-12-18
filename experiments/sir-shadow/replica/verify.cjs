'use strict';
// This is a consistency check on saved results. Live runs compare full answers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const saved = process.argv[2] ?? path.join(__dirname, 'results');
const qualification = path.join(__dirname, '../qualification');
const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n');
const rows = (name) => lines(path.join(saved, name + '.jsonl')).map(JSON.parse);

function pointGate() {
  const points = rows('points');
  assert.deepEqual(
    points.map((p) => p.pointRows),
    [512, 224, 224, 512],
  );
  for (const p of points) {
    assert.equal(p.total, 1_000_000);
    assert.equal(p.probes, 106);
    assert(p.maxCandidates > 512 && p.maxReads > 0 && p.maxReads < 32);
    assert(p.bytes > 0 && p.prepared > 0);
  }
  const baseline = points.filter((p) => p.pointRows === 512);
  for (const p of points.filter((p) => p.pointRows === 224)) {
    assert(p.bytes <= 0.7 * Math.min(...baseline.map((b) => b.bytes)));
    assert(p.prepared < 1.5 * Math.max(...baseline.map((b) => b.prepared)));
  }
  const [c] = rows('catalog');
  assert.equal(c.modules, 100_000);
  assert.equal(c.systems, 1029);
  assert.equal(c.pages, Math.ceil(c.modules / 12) + Math.ceil((c.modules + c.systems) / 12));
  assert.equal(c.probes, 13);
  assert(c.maxReads > 0 && c.maxReads < 32);
}

function checkQueries(r) {
  assert.equal(r.queries, r.matched + r.primaryOnly);
  assert(r.verified > 0 && r.modulePages > 0 && r.moduleReads > 0 && r.maxBlocks >= r.moduleReads);
  assert(r.moduleP50 > 0 && r.moduleP99 >= r.moduleP95 && r.moduleP95 >= r.moduleP50);
  assert(r.maxBlocks <= 8192 && r.maxStatements <= 400 && r.maxStatements > r.maxBlocks);
  assert(r.preparation.count > r.preparation.retained && r.preparation.retained > 0);
  assert(
    r.preparation.ms > 0 &&
      r.preparation.ms < 600000 &&
      r.preparation.scratchBytes < 12 * 1024 ** 3,
  );
  assert.match(r.order, /^[0-9a-f]{64}$/);
}

function checkCases() {
  const cases = rows('cases');
  const { events } = cases.pop();
  assert.deepEqual(
    cases.map((r) => r.index),
    [0, 1, 2],
  );
  assert.equal(new Set(cases.map((r) => r.publicId)).size, 3);
  for (const row of cases) {
    checkQueries(row);
    assert.equal(row.orderedModules, 4);
    assert.equal(row.matched, 44);
    assert.equal(row.primaryOnly, 4);
  }
  assert.deepEqual(events, [
    'old-page-after-advancement',
    'stale-cursor',
    'unadmitted-primary',
    'foreign-pin',
    'foreign-input',
    'missing-source',
    'wrong-workspace',
    'wrong-snapshot',
    'primary-denial',
    'unknown-state',
    'revoked-before',
    'revoked-after-primary',
    'revoked-during-shadow',
    'divergence',
    'quarantine',
    'independent-pin',
    'corrupt-directory',
    'budget',
    'retry',
  ]);
}

function checkHistory() {
  const original = rows('history-512');
  const current = rows('history');
  const revisions = lines(path.join(qualification, 'controls/revisions'));
  const expected = lines(path.join(qualification, 'evidence/oracle.jsonl')).map(JSON.parse);
  const crosswalk = JSON.parse(
    fs.readFileSync(path.join(qualification, 'evidence/comparison.json'), 'utf8'),
  ).rows;
  assert.equal(revisions.length, 4);
  for (const run of [original, current]) {
    assert.deepEqual(
      run.map((r) => r.revision),
      [...revisions].reverse(),
    );
    for (const r of run) {
      checkQueries(r);
      const index = revisions.indexOf(r.revision);
      assert.equal(r.publicId, expected.find((e) => e.i === index).legacy);
      const control = crosswalk.find((entry) => entry.revision === r.revision);
      assert.equal(r.publicId, control.public);
      assert.notEqual(r.publicId, control.alias);
      assert.equal(r.preparation.count, control.lanes.records.n + control.lanes.associations.n);
      assert.equal(r.orderedModules, 435);
      assert.equal(r.matched, 125);
      assert.equal(r.primaryOnly, 7);
      assert(r.primaryMs > 0 && r.primaryMs + r.preparation.ms < 600000);
    }
  }
  const comparable = (r) => [
    r.publicId,
    r.order,
    r.orderedModules,
    r.queries,
    r.matched,
    r.primaryOnly,
    r.verified,
    r.preparation.count,
    r.preparation.retained,
  ];
  assert.deepEqual(current.map(comparable), original.map(comparable));
  const sum = (fn) => current.reduce((n, r) => n + fn(r), 0);
  console.log(
    JSON.stringify({
      pins: current.length,
      matched: sum((r) => r.matched),
      primaryOnly: sum((r) => r.primaryOnly),
      inspected: sum((r) => r.verified),
      retained: sum((r) => r.preparation.retained),
      priorBytes: original.at(-1).sidecarBytes,
      directoryBytes: current.at(-1).sidecarBytes,
      maxStatements: Math.max(...current.map((r) => r.maxStatements)),
    }),
  );
}
pointGate();
if (process.argv[3] !== 'points') {
  checkCases();
  checkHistory();
}
console.log('Saved evidence checks passed.');
