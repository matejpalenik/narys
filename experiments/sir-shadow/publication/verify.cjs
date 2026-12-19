'use strict';
// Reconcile the saved observations with independently frozen IDs, order and
// inventories. Live equality, disclosure and transaction checks run in the trial.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const history = require('../qualification/evidence/comparison.json').rows;
const lines = (root, name) =>
  fs
    .readFileSync(path.join(root, name + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const positive = (n) => assert(Number.isFinite(n) && n > 0);
const caps = { statements: 400, rows: 24000, bytes: 24 * 1024 ** 2, items: 48000 };
const faults = [
  'foreign-workspace',
  'foreign-repository',
  'expired',
  'before-read',
  'after-read',
  'after-inspection',
  'invalid-handle',
  'stale-lookup-seal',
  'stale-primary-seal',
  'wrong-binding',
  'revoked-before-shadow',
  'revoked-after-shadow',
  'missing-position',
  'retry',
  'swapped-positions',
  'quarantine',
];
const extras = ['altered-cursor', 'cross-snapshot-cursor'];
function load(root, name) {
  const generated = name === 'check';
  const base = lines(
    path.join(__dirname, '../replica/results'),
    generated ? 'cases' : 'history',
  ).filter((r) => r.publicId);
  const [cluster, ...writes] = lines(root, name + '-writes');
  return { generated, cluster, writes, reads: lines(root, name + '-reads'), base };
}
function pass(row, reference, failures) {
  const { counts, modules } = row;
  assert.equal(row.order, reference.order);
  assert.equal(modules, reference.orderedModules);
  const tooLarge = row.tooLarge ?? 0;
  for (const n of [row.verified, row.unavailable, tooLarge])
    assert(Number.isSafeInteger(n) && n >= 0);
  const inspected = row.verified + row.unavailable + tooLarge;
  const expected = {
    overview: 1,
    modules: Math.ceil(modules / 9),
    body: row.bodies,
    callers: row.bodies,
    summary: row.bodies,
    workflow: 1,
    branch: 2,
    inspect: inspected,
    source: inspected,
    structure: counts.structure.matched,
    record: counts.record.matched,
    association: 0,
  };
  assert(row.bodies > 0 && row.bodies <= 3 && row.registrations === row.bodies);
  assert(row.verified > 0 && row.retained === row.verified + tooLarge);
  assert(counts.structure.matched >= row.bodies && counts.record.matched >= inspected + 3);
  assert.deepEqual(Object.keys(counts).sort(), Object.keys(expected).sort());
  let matches = 0;
  for (const [name, n] of Object.entries(expected)) {
    assert(Number.isSafeInteger(n) && n >= 0);
    assert.deepEqual(counts[name], {
      matched: n,
      'primary-only': 0,
      fallback: Number(name === 'record' || name === 'association'),
    });
    matches += n;
  }
  assert.equal(row.requests, matches + 2);
  for (const dist of [row.primaryMs, row.pairedMs, row.extraMs]) {
    assert.equal(dist.length, 3);
    dist.forEach(positive);
    assert(dist[0] <= dist[1] && dist[1] <= dist[2]);
  }
  for (const key of [
    'maxBlocks',
    'maxDecoded',
    'lookups',
    'lookupBytes',
    'lookupRows',
    'elapsedMs',
  ])
    positive(row[key]);
  assert(row.maxBlocks <= 8192 && row.maxDecoded <= 128 * 1024 ** 2);
  if (row.pairedMs[1] >= 150) failures.add('paired-p95');
  if (row.primaryMs[1] >= 150) failures.add('primary-p95');
  for (const [key, limit] of Object.entries(caps)) {
    positive(row.combinedMax[key]);
    if (row.combinedMax[key] > limit) failures.add('combined-' + key);
  }
  assert(Array.isArray(row.combinedOver));
  if (row.combinedOver.length) failures.add('combined-work');
  return matches;
}
function plans(probes, n, failures) {
  const sizes = {
    point: 1,
    batch: Math.min(128, n),
    first: Math.min(10, n),
    middle: Math.min(10, n - Math.floor(n / 2) - 1),
    last: 1,
  };
  for (const [name, size] of Object.entries(sizes)) {
    const { scans, returned, buffers } = probes[name];
    assert.equal(returned, size);
    positive(buffers);
    assert(scans.length > 0);
    for (const scan of scans) {
      positive(scan.loops);
      if (
        !['Index Scan', 'Index Only Scan', 'Bitmap Index Scan', 'Bitmap Heap Scan'].includes(
          scan.type,
        )
      )
        failures.add('unverified-plan-' + name);
      if (scan.removed > size) failures.add('wide-filter-' + name);
    }
  }
}
function check({ generated, cluster, writes, reads, base }, recompile = false) {
  const failures = new Set();
  assert.equal(base.length, generated ? 3 : 4);
  assert.equal(writes.length, base.length);
  assert.equal(reads.length, writes.length);
  assert.deepEqual(cluster, {
    stage: 'cluster',
    version: '19.0',
    vector: '0.8.7',
    fsync: 'on',
    sync: 'on',
    pages: 'on',
    buffers: '512MB',
  });
  let records = 0,
    matched = 0,
    requests = 0,
    verified = 0,
    unavailable = 0,
    tooLarge = 0,
    controls = 0;
  for (const [i, w] of writes.entries()) {
    const r = reads[i],
      h = history[i];
    const ref = generated ? base[i] : base.find((a) => a.revision === h.revision);
    assert.equal(w.index, i);
    assert.equal(r.index, i);
    assert.equal(r.historical, i !== writes.length - 1);
    assert.equal(w.snapshotId, ref.publicId);
    assert.equal(r.snapshotId, w.snapshotId);
    assert.equal(r.revision, w.revision);
    if (!generated) {
      assert.equal(w.revision, h.revision);
      assert.equal(w.snapshotId, h.public);
      assert.equal(w.records, h.lanes.records.n);
      assert.equal(r.prep.count, w.records + h.lanes.associations.n);
    } else assert.equal(w.records, 95);
    for (const v of [
      w.admissionMs,
      w.publishMs,
      w.auditMs,
      w.footprint.bytes,
      w.footprint.wal,
      w.peakKiB,
      r.oracleMs,
      r.peakKiB,
      r.prep.ms,
      r.prep.fileBytes,
      r.prep.manifestBytes,
    ])
      positive(v);
    if (!recompile) positive(r.setupMs);
    assert.equal(w.offsetBytes, 8 * w.records);
    assert.equal(w.batches, Math.ceil(w.records / 8192));
    assert(
      w.steps.length >= 2 && w.steps.every((t, j) => t > (w.steps[j - 1] ?? 0) && t < w.publishMs),
    );
    assert.deepEqual(w.controls, generated ? ['rollback', 'altered-capture', 'duplicate'] : []);
    assert.equal(r.prep.scratchBytes, w.offsetBytes);
    assert.equal(r.prep.count, ref.preparation.count);
    assert.equal(r.prep.retained, ref.preparation.retained);
    assert.equal(r.prep.retained, w.retained);
    if (i === 0) positive(r.prep.dataBlocks);
    if ((i === 1 && generated) || (i === 3 && !generated)) {
      assert.equal(r.prep.dataBlocks, 0);
      assert.equal(r.prep.addedBytes, r.prep.manifestBytes);
    }
    const checks = ref.orderedModules > 9 ? [...faults, ...extras] : faults;
    assert.deepEqual([...r.faults].sort(), [...checks].sort());
    controls += w.controls.length + r.faults.length;
    records += w.records;
    assert.equal(r.passes.length, 2);
    for (const result of r.passes) {
      matched += pass(result, ref, failures);
      for (const field of [
        'counts',
        'order',
        'verified',
        'unavailable',
        'tooLarge',
        'retained',
        'registrations',
      ])
        assert.deepEqual(result[field], r.passes[0][field]);
      requests += result.requests;
      verified += result.verified;
      unavailable += result.unavailable;
      tooLarge += result.tooLarge ?? 0;
    }
    plans(r.probes, ref.orderedModules, failures);
  }
  return {
    records,
    matched,
    requests,
    verified,
    unavailable,
    tooLarge,
    controls,
    failures: [...failures].sort(),
  };
}
if (require.main === module) {
  const root = process.argv[2] ?? path.join(__dirname, 'results');
  const generated = load(root, 'check');
  const slow = lines(root, 'check-recompile');
  const failed = check({ ...generated, reads: slow }, true);
  assert(failed.failures.includes('paired-p95'));
  const wire = lines(root, 'check-wire');
  const historical = load(root, 'history');
  const prefix = lines(root, 'history-prefix');
  assert.equal(prefix.length, 1);
  function comparable(r) {
    return {
      snapshotId: r.snapshotId,
      revision: r.revision,
      faults: r.faults,
      passes: r.passes.map((p) => ({
        counts: p.counts,
        order: p.order,
        verified: p.verified,
        unavailable: p.unavailable,
        tooLarge: p.tooLarge ?? 0,
        retained: p.retained,
        registrations: p.registrations,
      })),
    };
  }
  for (const rows of [slow, wire])
    assert.deepEqual(rows.map(comparable), generated.reads.map(comparable));
  assert.deepEqual(prefix.map(comparable), historical.reads.slice(0, 1).map(comparable));
  for (const [name, a] of [
    ['recompile', failed],
    ['wire', check({ ...generated, reads: wire })],
    ['generated', check(generated)],
    ['history', check(historical)],
  ]) {
    console.log(JSON.stringify({ name, ...a }));
    assert.deepEqual(a.failures, name === 'recompile' ? ['paired-p95'] : [], name + ' gates');
  }
}
module.exports = { load, check };
