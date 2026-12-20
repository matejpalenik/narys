'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { hash } = require('node:crypto');
const { pins } = require('../independent/worker.cjs');
const { observations } = require('./replicate.cjs');
const report = require('./results/callers.json');
const original = require('./results/summary.json');
const second = require('./results/replication.json');
const read = (f) =>
  fs.readFileSync(path.join(__dirname, f), 'utf8').trim().split('\n').map(JSON.parse);
const rows = read('results/callers.jsonl');
const previous = read('../independent/results/after/pins.jsonl');
const bytes = read('results/bytes.jsonl');
const previousBytes = read('../independent/results/after/bytes.jsonl');

test('every call site, contribution and citation agrees on the same ordered revisions in both clusters', () => {
  assert.equal(rows.length, pins.length * 10);
  assert.equal(rows.length, previous.length);
  assert.equal(rows.length, report.commits);
  assert.equal(second.callers.ordered, hash('sha256', JSON.stringify(observations(rows))));
  let served = 0,
    expected = 0,
    refused = 0;
  for (const [i, row] of rows.entries()) {
    const old = previous[i];
    for (const field of [
      'id',
      'n',
      'revision',
      'snapshot',
      'ordered',
      'evidence',
      'verified',
      'retained',
      'answers',
      'core',
      'limit',
      'served',
    ])
      assert.equal(row[field], old[field]);
    assert.equal(row.invalid, 0);
    assert.equal(row.repeats.length, 2);
    for (const trial of row.repeats) {
      for (const field of ['response', 'order', 'citations']) {
        assert.match(row.full[field], /^[0-9a-f]{64}$/);
        assert.equal(trial[field], row.full[field]);
      }
      assert.equal(trial.pages, Math.max(1, Math.ceil(row.full.candidates / report.limit)));
      assert(trial.maxStatements <= 400);
    }
    assert(row.full.candidates >= row.full.sites);
    assert(row.full.evidence >= row.full.sites);
    assert(row.full.contributions >= row.full.sites);
    assert(row.full.bindings >= row.full.contributions);
    assert.equal(row.compatibility, old.compatibility + row.index.bytes);
    served += row.otherMatches + 1;
    expected += row.expected;
    if (row.unpaged === 'reader-limit') refused++;
  }
  assert.equal(refused, original.refusals.length);
  assert.equal(report.unpaged.refused, refused);
  assert(refused > 0);
  assert.equal(served, expected);
  assert.deepEqual(report.withCallerWindows, { matched: served, expected });
  for (const field of [
    'candidates',
    'callers',
    'sites',
    'evidence',
    'bindings',
    'bases',
    'contributions',
    'operations',
    'qualifiers',
  ])
    assert.equal(
      report[field],
      rows.reduce((sum, r) => sum + r.full[field], 0),
    );
  assert.equal(
    report.index.bytes,
    rows.reduce((sum, r) => sum + r.index.bytes, 0),
  );
  assert.equal(original.export.files, rows.length);
  assert.equal(bytes.length, rows.length);
  for (const [i, file] of bytes.entries()) {
    const pin = rows[i];
    for (const field of ['id', 'n', 'revision', 'assembly', 'retained', 'encoded', 'producer'])
      assert.equal(file[field], previousBytes[i][field]);
    assert.equal(pin.revision, file.revision);
    for (const field of ['streamed', 'file', 'readback']) assert.equal(file[field], file.producer);
  }
  assert.equal(
    bytes.reduce((n, r) => n + r.encoded, 0),
    original.export.encoded,
  );
});

test('each session reaches the last page under the original limits and fails closed on damaged or revoked scopes', () => {
  assert.deepEqual(report.recovery, {
    smallerWindow: true,
    resumeAfterRevocation: true,
    damagedRootRejected: true,
    restored: true,
  });
  assert.equal(report.sessions.length, 2);
  assert.equal(second.callers.sessions.length, 2);
  for (const sessions of [report.sessions, second.callers.sessions])
    for (const [i, s] of sessions.entries()) {
      assert.equal(s.requests, rows.length);
      assert.equal(
        s.pages,
        rows.reduce((n, r) => n + r.repeats[i].pages, 0),
      );
      assert.equal(
        s.staleRejected,
        rows.reduce((n, r) => n + r.repeats[i].stale, 0),
      );
      assert(s.staleRejected > 0);
      for (const [field, cap] of Object.entries({
        statements: 400,
        rows: 24000,
        bytes: 24 * 1024 * 1024,
        items: 48000,
        elapsedMs: 10000,
        blocks: 8192,
        decoded: 128 * 1024 * 1024,
      })) {
        assert.equal(s[field].n, s.pages);
        assert(s[field].max <= cap);
      }
    }
});
