'use strict';
// Recheck the public evidence without opening a mirror, database or live app.
// Raw byte/evidence comparisons remain reproducible via the private run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pins: targets } = require('../independent/worker.cjs');
const dir = process.argv[2] ?? __dirname + '/results';
const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse);
const results = lines(dir + '/pins.jsonl'),
  controls = lines(dir + '/controls.jsonl');
const { witness } = require('../independent/report.cjs');
const references = lines(__dirname + '/../independent/results/pins.jsonl');
const labels = (app) => app.questions.map(([label]) => label);
const [recovery] = lines(dir + '/recovery.json');
const digest = (x) => assert.match(x, /^[a-f0-9]{64}$/);
const totals = {};
const sum = (list, f) => list.reduce((s, e) => s + f(e), 0);
const samples = {};
const refusals = new Map(controls.flatMap((row) => row.limits.map((x) => [x.snapshot, x])));
const { limits } = require('../qualification/reference/requests.cjs');
function validate(row, treatment) {
  const positive = treatment === 'positive';
  const { app: a } = row;
  assert.equal(a.current, treatment === 'worker' ? 409 : 200);
  assert.deepEqual(a.http.trace, [200, 200, 200, 200]);
  digest(a.http.source.digest);
  assert.equal(!!a.live, positive);
  if (positive) {
    digest(a.live.overview);
    digest(a.live.record);
    digest(a.live.facts);
    assert.equal(a.live.citations.length, 2);
    a.live.citations.forEach(digest);
  }
  const t = (totals[treatment] ??= {
    exact: 0,
    sets: 0,
    unserved: 0,
    verified: 0,
    unavailable: 0,
    other: 0,
    queries: {},
    stale: 0,
  });
  if (a.stale) t.stale++;
  if (treatment === 'worker') {
    assert.deepEqual(a.gaps[0], a.gaps[1]);
    digest(a.gaps[0].hash);
  }
  const slots = (samples[treatment] ??= [[], []]);
  for (const [
    label,
    status,
    left,
    leftHash,
    leftSet,
    leftMs,
    leftSQL,
    right,
    rightHash,
    rightSet,
    rightMs,
    rightSQL,
  ] of a.questions) {
    t.queries[label] = (t.queries[label] ?? 0) + 1;
    if (status === 'unserved') {
      assert.equal(label, 'callers');
      const check = refusals.get(a.snapshot);
      assert(check, 'missing independent refusal diagnostic');
      for (const [arm, observed] of [
        ['primary', left],
        ['shadow', right],
      ]) {
        const replay = check[arm];
        assert.equal(observed, replay.error);
        assert.equal(replay.result, 'reader-limit');
        assert.equal(replay.separate, true);
        if (observed === 'ERR_ASSERTION') {
          assert.equal(replay.originalRows, limits.rows);
          assert.equal(replay.rows, limits.rows);
          assert.equal(replay.after, false);
        } else assert.equal(observed, 'reader-limit');
      }
      if (left !== right) t.refusalDifferences = (t.refusalDifferences ?? 0) + 1;
      assert.equal(leftHash, null);
      assert.equal(rightHash, null);
      t.unserved++;
      continue;
    }
    assert.equal(left, right, label);
    digest(leftHash);
    digest(rightHash);
    if (status === 'set-equal') {
      assert(['records', 'provenance'].includes(label));
      assert.notEqual(leftHash, rightHash);
      digest(leftSet);
      assert.equal(leftSet, rightSet);
      t.sets++;
    } else {
      assert.equal(status, 'exact', label);
      assert.equal(leftHash, rightHash, label);
      t.exact++;
    }
    if (label.endsWith('-source')) {
      if (left === 'verified') t.verified++;
      else if (left === 'unavailable') t.unavailable++;
      else t.other++;
    }
    if (label === 'node-source') {
      assert.equal(leftHash, a.http.source.digest);
      assert.equal(left, a.http.source.status);
    }
    for (const [i, x] of [leftMs, rightMs].entries()) {
      assert(Number.isFinite(x) && x >= 0);
      slots[i].push(x);
    }
    for (const count of [leftSQL, rightSQL])
      assert(count === null || (Number.isInteger(count) && count >= 0));
  }
  for (const label of [
    'overview',
    'modules',
    'records',
    'provenance',
    'summary',
    'body',
    'node-source',
  ])
    assert(a.questions.some((q) => q[0] === label));
}
function job(j, positive) {
  assert.equal(j.state, 'complete');
  assert.equal(j.failure, null);
  assert.equal(j.active, positive ? 'ready' : 'failed');
  assert.equal(j.phase, positive ? 'published' : 'retained');
  assert.equal(j.historical, 'ready');
  assert.equal(j.eligibility, positive ? 'eligible' : 'withheld');
  assert.equal(j.app.snapshot, j.snapshot);
  assert.notEqual(j.structural, j.snapshot);
  assert.equal(j.artifactsChecked.length, positive ? 5 : 3);
  j.artifactsChecked.forEach(digest);
  assert(j.supplementBytes > 0 && j.artifactBytes > 0 && j.authorizations >= 2);
  assert(j.proof.count > 0 && j.proof.bytes > 0);
  digest(j.proof.digest);
  assert.equal(j.lanes.runs.n, 3);
  for (const k of ['records', 'associations', 'coverage', 'contexts', 'runs', 'facts', 'links']) {
    const { n, digest: hash } = j.lanes[k];
    assert(Number.isSafeInteger(n) && n >= 0);
    digest(hash);
  }
  validate(j, positive ? 'positive' : 'worker');
}
assert.equal(controls.length, targets.length);
assert.equal(results.length, 10 * targets.length);
assert.equal(recovery.pins, results.length);
assert.equal(references.length, results.length);
assert.equal(recovery.historicalPerArm, results.length);
assert.equal(recovery.browserJourneysPerArm, 3 * targets.length);
assert.equal(recovery.revoked, 2 * targets.length);
assert.equal(recovery.faultTrials.length, 1);
const [faultTrial] = recovery.faultTrials;
assert.equal(faultTrial.id, 0);
for (const k of [
  'outOfOrder',
  'stale',
  'expired',
  'signature',
  'missing',
  'badIndex',
  'corruption',
])
  assert.equal(faultTrial.failures[k], true);
for (const k of ['manifest', 'content', 'index', 'advance'])
  assert.equal(faultTrial.failures.rollbacks[k], true);
for (const [id, target] of targets.entries()) {
  const control = controls[id];
  assert.equal(control.repository, target.repository);
  assert.equal(control.rawMismatches, 0);
  assert.equal(control.count, 10);
  const history = lines(__dirname + '/../cross-repository/results/' + id + '/cold.jsonl');
  assert.equal(history.length, 10);
  assert.equal(history.at(-1).revision, target.tip);
  for (const [n, pin] of history.entries()) {
    const r = results[id * 10 + n],
      a = r.structural;
    assert.equal(r.n, n);
    assert.equal(r.id, id);
    assert.equal(r.revision, pin.revision);
    assert.equal(a.digest, pin.digest);
    assert.equal(a.encoded, pin.encoded);
    assert.equal(a.app.snapshot, pin.proof.snapshotId);
    assert(a.checkpoints >= 2);
    assert.equal(a.app.stale, n > 0);
    assert.equal(r.worker.app.stale, n > 0);
    for (const q of a.baseline) {
      assert.equal(q.label, 'callers');
      assert.equal(q.status, 'unserved');
      assert.equal(q.primary, 'reader-limit');
      assert.equal(q.shadow, 'reader-limit');
    }
    // Tie every page and every question, including repetitions, to the
    // previously frozen independent oracle. A matched omission must fail.
    const expected = references[id * 10 + n];
    assert.equal(expected.snapshot, a.app.snapshot);
    const original = a.app.questions.map(([label, result, , , , , , status, hash]) =>
      result === 'unserved' ? { label, error: status } : { label, status, hash },
    );
    assert.equal(witness(original), expected.answers);
    assert.deepEqual(labels(r.worker.app), labels(a.app));
    if (n === 0) assert.deepEqual(labels(control.positive.app), labels(a.app));
    validate(a, 'structure');
    job(r.worker, false);
    assert.equal(r.source.prior, r.worker.app.http.source.status);
    assert(['verified', 'too-large'].includes(r.source.status), 'unverified pinned citation');
    digest(r.source.digest);
    assert.equal(
      !!r.window,
      r.worker.app.questions.some((q) => q[1] === 'unserved'),
    );
    if (r.window) {
      const w = r.window;
      assert.equal(w.snapshot, r.worker.snapshot);
      for (const k of [
        'response',
        'sites',
        'callers',
        'candidates',
        'order',
        'evidence',
        'citations',
      ])
        assert.deepEqual(w[k], r.callerControl[k], k);
      assert(w.renewals > 0 && w.expiredDenied && w.revokedDenied);
      assert(w.pages > 1 && w.sites > 0 && w.evidence >= w.sites && w.candidates >= w.sites);
      digest(w.citations);
      digest(w.response);
      digest(w.order);
    }
  }
  const active = control.positive;
  assert.equal(active.base, results[id * 10].structural.app.snapshot);
  assert.equal(active.gapOnly, 'rejected');
  assert(active.added.includes('System'));
  assert.deepEqual([...active.app.live.citations].sort(), [...active.extraEvidence].sort());
  job(active, true);
}
const timings = {};
for (const [arm, slots] of Object.entries(samples)) {
  timings[arm] = slots.map((series) => {
    series.sort((a, b) => a - b);
    return [0.5, 0.95, 0.99].map((q) => series[Math.ceil(series.length * q) - 1]);
  });
}
const workers = results.map((x) => x.worker);
console.log(
  JSON.stringify(
    {
      histories: controls.length,
      pins: results.length,
      totals,
      timings,
      records: sum(workers, (x) => x.lanes.records.n),
      assertions: sum(workers, (x) => x.lanes.facts.n + x.lanes.links.n),
      excerpts: sum(workers, (x) => x.proof.count),
      evidenceBytes: sum(workers, (x) => x.proof.bytes),
      supplements: sum(workers, (x) => x.supplementBytes),
      artifacts: sum(workers, (x) => x.artifactsChecked.length),
      canonicalBytes: sum(results, (x) => x.structural.encoded),
      privatePages: sum(results, (x) => x.window?.pages ?? 0),
      citations: sum(results, (x) => x.window?.evidence ?? 0),
      fallbacks: sum(results, (x) => Number(x.source.prior === 'unavailable')),
      verified: sum(results, (x) => Number(x.source.status === 'verified')),
    },
    null,
    2,
  ),
);
