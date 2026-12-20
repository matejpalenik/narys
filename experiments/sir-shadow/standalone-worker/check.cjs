'use strict';
// Check portable receipts against the earlier dual-write trial, including
// the independent primary retained-byte measurements and every app response.
const assert = require('node:assert/strict');
const {
  verify,
  read,
  prior,
  controls,
  receipts,
  count,
  rounds,
} = require('../payload-free/check.cjs');
function verifyPublication(dir, source = false) {
  const [checks] = read(dir, 'checks.json');
  const rows = read(dir, 'snapshots.jsonl');
  const publications = read(dir, 'publications.jsonl');
  const snapshots = rounds + receipts.length;
  if (source)
    assert.deepEqual(checks.provision, {
      'compact.pin': 0,
      'compact.block': 0,
      'compact.compat': 0,
      'native.base': 0,
      'native.sir_snapshot': 0,
      'native.delivery': 0,
    });
  else {
    assert.equal(checks.provision.pins, rounds);
    for (const k of ['block', 'compat'])
      assert(Number.isSafeInteger(checks.provision[k]) && checks.provision[k] > 0);
  }
  for (const [stage, probe] of [
    ['initial', checks.initial],
    ['during', checks.during],
    ['published', checks.published],
    ['after', checks.after],
  ]) {
    const {
      absent,
      denied,
      insertsDenied,
      clients,
      writes,
      bases,
      completed,
      deliveries,
      headers,
      scenes,
    } = probe;
    assert.equal(source && stage === 'initial' ? 'empty' : stage, probe.stage);
    assert.deepEqual(absent, checks.initial.absent);
    assert.equal(new Set(absent).size, 33);
    for (const name of [
      'sir_worker_job',
      'sir_completed_revision',
      'sir_revision',
      'sir_snapshot',
      'sir_scene_request',
      'sir_snapshot_verification',
      'sir_record',
      'sir_assertion',
      'sir_retained_excerpt',
      'sir_record_block',
      'sir_resolved_record',
    ])
      assert(absent.includes(name), name);
    assert.equal(clients, 3 + count * 3);
    assert.equal(denied, clients * absent.length);
    assert.equal(insertsDenied, 29);
    assert.equal(writes, 0);
    if (source && stage === 'initial') assert.equal(bases, 0);
    else if (source && stage === 'during')
      assert(bases > 0 && bases <= rounds && bases <= completed && completed <= bases + count);
    else assert.equal(bases, rounds);
    assert.equal(completed, deliveries);
    assert.equal(headers, bases + completed);
    if (stage === 'initial') assert.equal(deliveries + scenes, 0);
    else if (stage === 'during') assert(deliveries > 0 && deliveries < receipts.length);
    else {
      assert.equal(headers, snapshots);
      assert.equal(deliveries, receipts.length);
      assert(scenes > 0);
    }
  }
  assert.equal(checks.recovery.length, count);
  for (const [id, r] of checks.recovery.entries()) {
    assert.deepEqual(r, {
      id,
      historical: 10,
      withheld: 409,
      signedRevoked: 404,
      corrupt: 503,
      recovered: true,
      stale: true,
      wrong: true,
      unsupported: true,
      binding: true,
      retry: true,
      blocked: true,
      invalidation: ['block', 'compat', 'pin', 'head'].map((x) => [x, 10]),
      interruptedRead: true,
      unavailable: 404,
      revoked: 404,
    });
  }
  const { primary, shadow } = checks.storage;
  for (const item of [primary, shadow]) {
    assert.equal(item.usage.jobs, receipts.length);
    assert.equal(item.usage.completed, receipts.length);
    assert.equal(item.usage.snapshots, snapshots);
    assert(item.usage.scenes > 0 && item.usage.declarations > 0 && item.usage.outcomes > 0);
    assert(item.bytes > item.indexes && item.indexes > 0);
    assert(Object.values(item.allocations).every((x) => Number.isSafeInteger(x) && x > 0));
    assert.equal(
      Object.values(item.allocations).reduce((a, b) => a + b, 0),
      item.bytes,
    );
  }
  assert.equal(shadow.usage.declarations, primary.usage.declarations);
  assert.deepEqual(shadow.artifacts, primary.artifacts);
  assert.match(shadow.artifacts.digest, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(shadow.allocations).sort(), [
    'bases',
    'jobs',
    'publication',
    'scenes',
  ]);
  const expected = new Map(receipts.map((x) => [[x.id, x.n, x.positive].join('/'), x]));
  assert.equal(publications.length, receipts.length);
  let refs = 0,
    bytes = 0,
    extra = 0,
    baseSpans = 0;
  const digest = /^[a-f0-9]{64}$/;
  for (const p of publications) {
    const key = [p.id, p.n, p.positive].join('/');
    const old = expected.get(key);
    assert(old);
    expected.delete(key);
    for (const field of [
      'id',
      'n',
      'positive',
      'snapshot',
      'revision',
      'readable',
      'ordered',
      'mode',
      'retained',
      'newRows',
      'faults',
    ])
      assert.deepEqual(p[field], old[field], key + ' ' + field);
    const item = p.positive ? controls[p.id].positive : prior[10 * p.id + p.n].worker;
    assert.equal(p.oldMs, item.ms);
    assert.deepEqual(p.reference, p.tested);
    assert.match(p.tested.descriptor, digest);
    assert.match(p.tested.signed, digest);
    assert.deepEqual(
      p.tested.artifacts.map(([id]) => id),
      item.artifactsChecked,
    );
    assert.equal(
      p.tested.artifacts.reduce((sum, [, n]) => sum + n, 0),
      item.artifactBytes,
    );
    assert.deepEqual(p.excerpts, item.proof);
    if (p.positive) assert.equal(p.base, undefined);
    else {
      assert.deepEqual(p.base, item.proof);
      baseSpans += p.base.count;
    }
    for (const name of [
      'ms',
      'structuralMs',
      'oldStructuralMs',
      'prepareMs',
      'writeMs',
      'commitMs',
      'bytes',
    ])
      assert(Number.isFinite(p[name]) && p[name] >= 0);
    assert(p.bytes > 0);
    extra += p.bytes;
    refs += item.artifactsChecked.length;
    bytes += item.artifactBytes;
  }
  assert.equal(expected.size, 0);
  assert.equal(extra, shadow.encoded);
  assert.equal(
    checks.preRestart,
    require('node:crypto').hash('sha256', JSON.stringify(publications)),
  );
  function stats(field) {
    const v = publications.map((p) => p[field]).sort((a, b) => a - b);
    const q = (f) => v[Math.ceil(f * v.length) - 1];
    return { total: v.reduce((a, b) => a + b, 0), p50: q(0.5), p95: q(0.95), p99: q(0.99) };
  }
  return {
    ...verify(rows, checks),
    baseSpans,
    refs,
    bytes,
    extra,
    ms: stats('ms'),
    priorDualMs: stats('oldMs'),
    prepareMs: stats('prepareMs'),
    commitMs: stats('commitMs'),
    primaryBytes: primary.bytes,
    shadowBytes: shadow.bytes,
  };
}
module.exports = { verifyPublication };
if (require.main === module)
  console.log(JSON.stringify(verifyPublication(process.argv[2] ?? __dirname + '/results')));
