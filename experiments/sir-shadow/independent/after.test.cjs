'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { hash } = require('node:crypto');
const { pins } = require('./worker.cjs');
const { collect } = require('../cross-repository/run.cjs');
const { stable } = require('./replication.cjs');
const read = (f) =>
  fs
    .readFileSync(path.join(__dirname, 'results', f), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const current = () => read('after/pins.jsonl');
const report = require('./results/after/summary.json');

test('every measured export matches the frozen full producer, including retained evidence', () => {
  const rows = read('after/bytes.jsonl');
  assert.equal(
    report.export.exporter,
    hash('sha256', fs.readFileSync(require.resolve('./draft4.cjs'))),
  );
  assert.equal(report.export.files, pins.length * 10);
  assert.equal(rows.length, report.export.files);
  assert.equal(
    rows.reduce((n, r) => n + r.encoded, 0),
    report.export.encoded,
  );
  for (const id of pins.keys()) {
    const { cold, wire } = collect(
      path.resolve(__dirname, '../cross-repository/results', String(id)),
    );
    for (const [n, c] of cold.entries()) {
      const r = rows[10 * id + n];
      assert.equal(r.id, id);
      assert.equal(r.n, n);
      assert.equal(r.revision, c.revision);
      assert.equal(r.assembly, c.proof.assembly);
      assert.equal(r.retained, c.evidence.digest);
      assert.equal(r.encoded, c.encoded);
      assert.notEqual(wire[n].digest, c.digest);
      for (const field of ['producer', 'streamed', 'file', 'readback'])
        assert.equal(r[field], c.digest);
    }
  }
});
test('native inventory, request witnesses, limitations and storage match the original run', () => {
  const omitTiming = (rows) => stable(rows).map(({ writerMs, validationMs, ...r }) => r);
  assert.deepEqual(omitTiming(current()), omitTiming(read('pins.jsonl')));
  const prior = require('./results/summary.json');
  assert.deepEqual(report.repositories, prior.repositories);
  assert.deepEqual(report.audit.inventory, prior.audit.inventory);
  const replica = require('./results/after/replication.json');
  require('./replication.cjs').compareTransport(
    report.refusals,
    replica.transport.refusals,
    read('after/frames.jsonl'),
    replica.transport.frames,
  );
  assert.equal(replica.orderAndResults, hash('sha256', JSON.stringify(stable(current()))));
  for (const session of [...report.sessions, ...replica.sessions]) {
    assert.deepEqual(session.catalog, prior.sessions[0].catalog);
    assert.equal(session.refused, report.refusals.length);
    assert.equal(session.matched + session.refused, session.requests);
  }
});
test('all private windows and references were checked at their own public pins', () => {
  const windows = read('after/windows.jsonl');
  const history = current();
  assert.equal(windows.length, pins.length);
  for (const [id, study] of windows.entries()) {
    assert.equal(study.id, id);
    const rows = history.filter((row) => row.id === id);
    assert.equal(study.rows.length, rows.length);
    assert.equal(study.staleRefs, study.rows.slice(0, -1).filter((r) => r.points).length);
    assert.equal(study.staleCursors, study.rows.slice(0, -1).filter((r) => r.pages > 1).length);
    for (const [n, s] of study.rows.entries()) {
      assert.equal(s.n, n);
      assert.equal(s.revision, rows[n].revision);
      assert.equal(s.modules, rows[n].modules);
      assert.equal(s.pages, Math.ceil(s.modules / 12));
      assert.equal(s.points, Math.min(2, s.modules));
      for (const k of ['verifiedWindows', 'verifiedRecords', 'stableOrder', 'root'])
        assert.match(s[k], /^[a-f0-9]{64}$/);
      if (s.reused) {
        assert.equal(s.blocks, 0);
        assert.equal(s.root, study.rows[n - 1].root);
        assert.equal(s.stableOrder, study.rows[n - 1].stableOrder);
      }
    }
    for (const k of ['points', 'pages']) {
      assert.equal(
        study[k].blocks.n,
        study.rows.reduce((t, r) => t + r[k], 0),
      );
      assert(study[k].statements.max <= 400);
      assert(study[k].blocks.max <= 8192);
    }
  }
});

test('different issuer signature encodings explain only their measured byte charges', () => {
  const { compareTransport } = require('./replication.cjs');
  const pin = { id: 0, n: 1, frame: 'known', bytes: 400, signatureBytes: 64, signatureJSON: 250 };
  const other = { ...pin, bytes: 403, signatureJSON: 253 };
  const refusals = (bytes) => [
    { id: 0, n: 1, label: 'callers', sessions: [{ bytes, rows: 399, statements: 400 }] },
  ];
  compareTransport(refusals(9000), refusals(9009), [pin], [other]);
  assert.throws(
    () => compareTransport(refusals(9000), refusals(9010), [pin], [other]),
    /unexplained/,
  );
  assert.throws(
    () =>
      compareTransport(refusals(9000), refusals(9009), [pin], [{ ...other, frame: 'different' }]),
    /signed payload/,
  );
  assert.throws(() =>
    compareTransport(refusals(9000), refusals(9009), [pin], [{ ...other, bytes: 404 }]),
  );
});
