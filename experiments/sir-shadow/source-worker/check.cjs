'use strict';
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { verifyPublication } = require('../standalone-worker/check.cjs');
const { read, count, rounds } = require('../payload-free/check.cjs');
const digest = /^[a-f0-9]{64}$/;
function expectSource(checks, bases, publications) {
  assert.equal(checks.baseRestart, hash('sha256', JSON.stringify(bases)));
  assert.equal(bases.length, rounds);
  assert.equal(checks.appendFaults.length, count);
  for (const probe of [checks.published, checks.after])
    assert.equal(probe.compactDenied, 3 + count * 3);
  const totals = {
    inputs: 0,
    programs: 0,
    visited: 0,
    built: 0,
    blocks: 0,
    bytes: 0,
    compat: 0,
    compatBytes: 0,
    retained: 0,
    verified: 0,
    hidden: 0,
  };
  for (let id = 0; id < count; id++) {
    assert.deepEqual(checks.appendFaults[id], {
      id,
      duplicate: true,
      conflict: true,
      gap: true,
      parent: true,
      stale: true,
      corrupt: true,
      missing: true,
      missingIndex: true,
      interrupted: ['manifest', 'content', 'index', 'advance'],
      denied: 5,
    });
    const reference = __dirname + '/../cross-repository/results/' + id;
    const cold = read(reference, 'cold.jsonl');
    const writer = read(reference, 'first-writer.jsonl');
    assert.equal(cold.length, 10);
    assert.equal(writer.length, 10);
    for (const [n, c] of cold.entries()) {
      const b = bases[id * 10 + n],
        w = writer[n];
      const job = publications.find((p) => p.id === id && p.n === n && !p.positive);
      assert.deepEqual([b.id, b.n, b.revision], [String(id), n, c.revision]);
      assert.equal(b.revision, job.revision);
      assert.equal(b.input, c.inputScope);
      assert.equal(b.snapshot, c.proof.snapshotId);
      assert.equal(b.assembly, c.proof.assembly);
      assert.equal(b.ordered, c.proof.ordered);
      assert.equal(b.sourceEvidence, c.proof.excerpts);
      assert.equal(b.retained.n, c.proof.retained);
      assert.deepEqual(b.retained, job.retained);
      assert.equal(b.indexEntries, c.proof.lanes.records.n + c.proof.lanes.associations.n);
      for (const k of [
        'root',
        'indexRoot',
        'blocks',
        'payloadBytes',
        'reuse',
        'programs',
        'visited',
        'built',
        'skipped',
      ])
        assert.equal(b[k], w[k], k);
      assert.deepEqual(b.before, b.after);
      assert.equal(b.content, b.after.content);
      for (const x of [b.primary, b.shadow, b.content, b.after.block.digest, b.after.compat.digest])
        assert.match(x, digest);
      assert.notEqual(b.primary, b.shadow);
      assert.equal(b.hidden, n === 0 ? 2 : 0);
      for (const [table, stat] of [
        ['block', b.written],
        ['compat', b.compat],
      ]) {
        const stored = b.after[table];
        assert.equal(stored.count, stat.inserted);
        assert.equal(stored.bytes, stat.added);
        assert(stat.inserted <= stat.count && stat.added <= stat.bytes);
        if (!stored.count) assert.equal(stored.digest, hash('sha256', ''));
        else assert(stored.bytes > 32 * stored.count);
      }
      assert.equal(b.blocks, b.written.count);
      assert.equal(b.blocks, b.written.inserted);
      assert.equal(b.payloadBytes, b.written.bytes);
      assert.equal(b.payloadBytes, b.written.added);
      assert(b.compat.count > 0);
      for (const field of [
        'setupMs',
        'sourceMs',
        'analysisMs',
        'indexMs',
        'proofMs',
        'appendMs',
        'sortBytes',
        'archiveBytes',
        'peakKiB',
        'workerPeakKiB',
      ])
        assert(Number.isSafeInteger(b[field]) && b[field] >= 0, field);
      assert(b.peakKiB > 0 && b.workerPeakKiB >= b.peakKiB);
      totals.inputs++;
      for (const key of ['programs', 'visited', 'built', 'blocks', 'hidden']) totals[key] += b[key];
      totals.bytes += b.payloadBytes;
      totals.compat += b.compat.inserted;
      totals.compatBytes += b.compat.added;
      totals.retained += b.retained.n;
      totals.verified += c.proof.verified;
    }
  }
  const timing = (field) => {
    const xs = bases.map((x) => x[field]).sort((a, b) => a - b);
    const q = (p) => xs[Math.ceil(p * xs.length) - 1];
    return { sum: xs.reduce((a, b) => a + b, 0), p50: q(0.5), p95: q(0.95), p99: q(0.99) };
  };
  return {
    ...totals,
    peakKiB: Math.max(...bases.map((r) => r.workerPeakKiB)),
    timing: Object.fromEntries(
      ['analysisMs', 'proofMs', 'indexMs', 'sourceMs', 'appendMs'].map((k) => [k, timing(k)]),
    ),
  };
}
function verify(dir) {
  const common = verifyPublication(dir, true);
  const [checks] = read(dir, 'checks.json');
  const source = expectSource(checks, read(dir, 'bases.jsonl'), read(dir, 'publications.jsonl'));
  return { ...common, source };
}
module.exports = { verify, expectSource };
if (require.main === module)
  console.log(JSON.stringify(verify(process.argv[2] ?? __dirname + '/results')));
