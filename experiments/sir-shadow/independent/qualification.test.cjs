'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, generateKeyPairSync, sign, hash } = require('node:crypto');
const { zstdCompressSync } = require('node:zlib');
const { decode } = require('./database.cjs');
const { verifyBlock } = require('./publication.cjs');
const { measure, witness, distribution } = require('./report.cjs');
const { diff } = require('./compare.cjs');

const served = (label, value) => ({
  label,
  status: 'served',
  hash: hash('sha256', value),
  metrics: { statements: 4, rows: 9, items: 11, bytes: 1024 },
  stats: { missingLocator: 0 },
});
function history() {
  return Array.from({ length: 3 }, (_, n) => ({
    id: 0,
    n,
    stale: Number(n > 0),
    moduleCount: 2,
    plan: { modules: ['a', 'b'] },
    errors: [],
    entries: [
      served('modules', 'first' + n),
      served('modules', 'second' + n),
      served('node-source', 'evidence' + n),
    ],
  }));
}
test('missing pins, reordered observations, missing source and broken scope cannot count as matches', () => {
  const baseline = history();
  assert.throws(() => diff(baseline, baseline.slice(1)));
  for (const mutate of [
    (r) => r.entries.reverse(),
    (r) => r.entries.pop(),
    (r) => (r.entries[2].status = 'unavailable'),
    (r) => (r.entries[1].hash = r.entries[0].hash),
    (r) => (r.entries[1].hash = undefined),
    (r) => (r.entries[2].label = 'node-overview'),
  ]) {
    const altered = history();
    mutate(altered[1]);
    assert(diff(baseline, altered)[1].failures.length);
    assert.throws(() => measure(baseline[1], altered[1]));
    assert.notEqual(witness(baseline[1].entries), witness(altered[1].entries));
  }
  for (const mutate of [
    (r) => (r.stale = 0),
    (r) => (r.moduleCount = 0),
    (r) => r.entries[0].stats.missingLocator++,
    (r) => (r.entries[0].metrics.statements = 401),
  ]) {
    const pin = history()[1];
    mutate(pin);
    assert.throws(() => measure(baseline[1], pin));
  }
});
test('a matching refusal remains a failed strict gate and an unserved request', () => {
  const x = history()[0];
  x.entries[1] = { label: 'modules', error: 'reader-limit' };
  x.errors.push({ label: 'modules', reason: 'reader-limit' });
  const y = structuredClone(x);
  assert.deepEqual(measure(x, y), { served: 2, limit: 1, invalid: 0 });
  assert(diff([x], [y])[0].failures.length);
  y.entries[1].error = 'deadline';
  assert.throws(() => measure(x, y));
});
test('no change of authority, repository, sequence, snapshot, parent or revision can reuse a signed binding', () => {
  const pair = generateKeyPairSync('ed25519');
  const fields = { space: 'w0', n: 1, snapshot: 's', revision: 'r', parent: 'p' };
  const body = JSON.stringify({ ...fields, cache: 'a' });
  const row = { ...fields, body, signature: sign(null, Buffer.from(body), pair.privateKey) };
  assert.deepEqual(decode(pair.publicKey, row), JSON.parse(body));
  for (const k of Object.keys(fields))
    assert.throws(() => decode(pair.publicKey, { ...row, [k]: 'changed' }));
  assert.throws(() =>
    decode(pair.publicKey, { ...row, body: JSON.stringify({ ...fields, cache: 'b' }) }),
  );
  assert.throws(() => decode(generateKeyPairSync('ed25519').publicKey, row));
});
test('recompressed page substitutions and truncated payloads fail independent of row size', () => {
  for (let n = 1; n < 8192; n *= 2) {
    const bytes = randomBytes(n);
    const digest = hash('sha256', bytes, 'buffer');
    const page = zstdCompressSync(bytes);
    verifyBlock(digest, page);
    assert.throws(() => verifyBlock(digest, page.subarray(0, -1)));
    bytes[n - 1] ^= 1;
    assert.throws(() => verifyBlock(digest, zstdCompressSync(bytes)));
  }
});
test('the latency distribution uses nearest rank, including slow attempts', () => {
  assert.deepEqual(distribution([15, 1, 1, 8, 2]), { n: 5, p50: 2, p95: 15, p99: 15, max: 15 });
  assert.throws(() => distribution([]));
});

test('published evidence reconciles with the frozen independent cold lanes, not just row counts', () => {
  const path = require('node:path');
  const fs = require('node:fs');
  const { pins } = require('./worker.cjs');
  const read = (file) =>
    fs.readFileSync(path.join(__dirname, file), 'utf8').trim().split('\n').map(JSON.parse);
  const rows = read('results/pins.jsonl');
  const summary = require('./results/summary.json');
  const sum = (k) => rows.reduce((a, x) => a + x[k], 0);
  assert.equal(rows.length, 10 * pins.length);
  assert.equal(summary.audit.pins, rows.length);
  assert.equal(sum('core'), summary.audit.inventory.block.bytes);
  assert.equal(sum('compatibility'), summary.audit.inventory.compat.bytes);
  assert.equal(sum('verified'), summary.storage.all.verified);
  assert.equal(sum('retained'), summary.storage.all.retained);
  assert.equal(summary.endpointRequests, rows.length * 4);
  for (const [id, pin] of pins.entries()) {
    const frozen = read('../cross-repository/results/' + id + '/cold.jsonl');
    const local = rows.filter((v) => v.id === id);
    assert.equal(local.length, frozen.length);
    assert.equal(local.at(-1).revision, pin.tip);
    for (const [n, row] of local.entries()) {
      const { revision, proof } = frozen[n];
      assert.equal(row.revision, revision);
      assert.equal(row.snapshot, proof.snapshotId);
      assert.equal(row.evidence, proof.excerpts);
      assert.equal(row.ordered, proof.ordered);
      assert.equal(row.verified, proof.verified);
      assert.equal(row.retained, proof.retained);
      assert.equal(row.invalid, 0);
      assert.match(row.answers, /^[0-9a-f]{64}$/);
      if (row.kind === 'unchanged') assert.equal(row.core + row.programs + row.bodies, 0);
    }
  }
  for (const trial of summary.sessions) {
    assert.equal(trial.matched, sum('served'));
    assert.equal(trial.refused, sum('limit'));
    assert.equal(trial.requests, trial.matched + trial.refused);
    assert.equal(trial.stale, rows.length - pins.length);
  }
});

test('the second cluster has the same logical payload, answers, and refusal inventory', () => {
  const { stable } = require('./replication.cjs');
  const first = require('./results/summary.json');
  const other = require('./results/replication.json');
  const rows = require('node:fs')
    .readFileSync(__dirname + '/results/pins.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(hash('sha256', JSON.stringify(stable(rows))), other.orderAndResults);
  assert.deepEqual(other.audit.inventory, first.audit.inventory);
  assert.equal(other.audit.pins, first.audit.pins);
  assert.equal(other.requests, first.endpointRequests);
  for (const s of other.sessions) assert.deepEqual(s.catalog, first.sessions[0].catalog);
});
