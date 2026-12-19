'use strict';
// Offline evidence verifier. The selector and compatibility exporter do
// not import this code. All expectations come from separate executions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const expected = require('../qualification/evidence/comparison.json').rows;
const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
const previous = lines(__dirname + '/../references/results/history-writes.jsonl');
const boundaries = ['analyses', 'bodies', 'drafts', 'admissions', 'schemas', 'evidence', 'jena'];
function measured(row, skip) {
  assert(Number.isFinite(row.ms) && row.ms > 0);
  assert(row.peakKiB > 0);
  for (const key of boundaries) {
    const n = row.calls[key];
    assert(Number.isSafeInteger(n) && (skip ? n === 0 : n > 0), key + ' count');
  }
}
function verify(folder, profile) {
  const history = profile === 'history';
  assert(history || profile === 'check');
  const get = (kind) => lines(path.join(folder, profile + '-' + kind + '.jsonl'));
  const controls = get('full'),
    trial = get('trial'),
    probes = get('probe'),
    audits = get('audit');
  const indices = history ? [0, 1, 2, 3] : [0, 1, 2];
  const rebound = history ? 3 : 1;
  for (const set of [controls, trial, probes])
    assert.deepEqual(
      set.map((r) => r.index),
      indices,
    );
  assert.deepEqual(
    audits.map((r) => r.index),
    history ? [rebound] : indices,
  );
  for (const index of indices) {
    const c = controls[index],
      t = trial[index],
      p = probes[index];
    const hit = index === rebound;
    for (const row of [t, p]) {
      assert.equal(row.revision, c.revision);
      assert(row.environmentMs > 0 && row.acquisitionMs >= 0);
      assert(row.witness.blocks > 0 && row.witness.bytes > 0);
    }
    assert.match(p.witness.sourceDigest, /^[a-f0-9]{64}$/);
    assert.deepEqual(p.witness, t.witness);
    assert.equal(t.kind, hit ? 'rebind' : 'full');
    assert.equal(p.kind, hit ? 'rebind' : 'retry');
    measured(c, false);
    measured(t, hit);
    measured(p, true);
    assert(t.totalMs >= t.ms && t.receiptBytes > 0);
    if (!hit) {
      assert.deepEqual(t.calls, c.calls);
      assert.equal(t.seed.snapshotId, c.snapshotId);
      assert.equal(t.seed.assembly, c.assembly);
    } else {
      const earlier = controls[index - 1];
      assert.equal(t.seed, undefined);
      assert.notEqual(c.revision, earlier.revision);
      assert.notEqual(c.inputScope, earlier.inputScope);
      assert.notEqual(c.assembly, earlier.assembly);
      assert.notEqual(c.snapshotId, earlier.snapshotId);
      assert.notEqual(t.witness.sourceDigest, trial[index - 1].witness.sourceDigest);
      assert.equal(t.receiptBytes, trial[index - 1].receiptBytes);
      assert.deepEqual(c.lanes.runs, earlier.lanes.runs);
    }
    if (history) {
      const prior = expected[index],
        lookup = previous[index];
      assert.equal(c.revision, prior.revision);
      assert.equal(c.revision, lookup.revision);
      assert.equal(c.assembly, prior.assembly);
      assert.equal(c.snapshotId, prior.public);
      assert.equal(c.snapshotId, lookup.snapshotId);
      assert.deepEqual(c.lanes, prior.lanes);
      assert.equal(c.spans.n, prior.candidate.verified);
      assert.equal(c.kept.n, prior.full.retained);
      assert.equal(c.kept.n, lookup.legacy.retained);
      assert.equal(hit, lookup.stable.reused);
      if (hit) {
        assert.equal(prior.candidate.content, expected[index - 1].candidate.content);
        assert.equal(prior.candidate.root, expected[index - 1].candidate.root);
      }
    }
    assert.equal(p.warm.length, 30);
    assert.deepEqual(
      p.warm,
      [...p.warm].sort((a, b) => a - b),
    );
    assert(p.warm.every((ms) => Number.isFinite(ms) && ms > 0));
    for (const n of [50, 95, 99])
      assert.equal(p['p' + n], p.warm[Math.ceil((n * p.warm.length) / 100) - 1]);
    assert(p.p95 < 500, 'missed warm p95 budget');
  }
  for (const a of audits) {
    measured(a, true);
    const c = controls[a.index];
    for (const name of [
      'revision',
      'snapshotId',
      'assembly',
      'inputScope',
      'ordered',
      'lanes',
      'spans',
      'kept',
    ]) {
      assert.deepEqual(a[name], c[name], 'differential mismatch in ' + name);
    }
    assert(a.sortBytes > 0 && a.blockReads > 0);
  }
  console.log(
    profile + ' passed',
    JSON.stringify({
      fullMs: controls.map((c) => c.ms),
      candidateMs: trial.map((c) => c.totalMs),
      bodies: trial.map((c) => c.calls.bodies),
      warmP95: probes.map((p) => p.p95),
      reboundExportMs: audits.find((a) => a.index === rebound).ms,
    }),
  );
}
const [folder = __dirname + '/results', profile] = process.argv.slice(2);
for (const p of profile ? [profile] : ['check', 'history']) verify(folder, p);
