'use strict';
// This gate checks the saved observations. Only a live replay compares responses.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = process.argv[2] ?? path.join(__dirname, 'results');
const archive = path.join(__dirname, '../replica/results');
const read = (dir, file) =>
  fs
    .readFileSync(path.join(dir, file + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const approaches = ['complete', 'catalog', 'session', 'shared'];
const controls = [
  'foreign-workspace',
  'foreign-revision',
  'primary-refusal',
  'item-budget',
  'revoked-before-return',
  'revoked-before-read',
  'no-revoked-hints',
  'matched-hint',
  'divergence',
  'no-retry-after-divergence',
  'missing-position',
  'retry-after-miss',
  'wrong-position',
  'position-quarantine',
];
const sum = (values) => values.reduce((n, x) => n + x, 0);
const ceilings = {
  maxStatements: 400,
  maxBlocks: 8192,
  maxDecoded: 128 * 1024 ** 2,
  maxRows: 24000,
  maxBytes: 24 * 1024 ** 2,
  maxItems: 48000,
};

function checkTrace(row, baseline) {
  assert.equal(row.requests, row.matched + row.primaryOnly + row.fallback);
  assert.equal(row.requests, baseline.requests);
  assert.equal(row.primaryOnly, baseline.primaryOnly);
  assert.equal(row.fallback, sum(Object.values(row.misses)));
  assert.equal(row.modulePages, row.counts.modules.matched);
  assert.equal(row.counts.modules.fallback, 0);
  assert.equal(row.counts.overview?.fallback ?? 0, 0);
  const [p50, p95, p99] = row.moduleMs;
  assert(p50 > 0 && p95 >= p50 && p99 >= p95 && p95 < 150, 'module latency gate');
  assert.deepEqual(Object.keys(row.counts), Object.keys(baseline.counts));
  for (const [label, c] of Object.entries(row.counts)) {
    const expected = baseline.counts[label];
    assert.equal(c['primary-only'], expected['primary-only']);
    assert.equal(c.matched + c.fallback, expected.matched);
    assert(Object.values(c).every((n) => Number.isSafeInteger(n) && n >= 0));
  }
  for (const [name, key] of [
    ['matched', 'matched'],
    ['primaryOnly', 'primary-only'],
    ['fallback', 'fallback'],
  ])
    assert.equal(row[name], sum(Object.values(row.counts).map((c) => c[key])));
  for (const [name, limit] of Object.entries(ceilings)) {
    assert(Number.isSafeInteger(row[name]) && row[name] > 0 && row[name] <= limit, name);
  }
}

function checkPass({ summary, fixed, linked, opened }, reference) {
  for (const field of [
    'publicId',
    'order',
    'orderedModules',
    'queries',
    'matched',
    'primaryOnly',
    'verified',
    'modulePages',
  ])
    assert.equal(summary[field], reference[field], field);
  assert.equal(fixed.complete.requests, summary.queries);
  assert.equal(fixed.complete.matched, summary.matched);
  assert.equal(fixed.complete.modulePages, summary.modulePages);
  for (const group of [fixed, linked]) {
    assert.deepEqual(Object.keys(group), approaches);
    for (const name of approaches) checkTrace(group[name], group.complete);
    assert.equal(group.complete.fallback, 0);
    assert.equal(group.catalog.hits, 0);
    assert(group.shared.sql > 0 && group.shared.sqlRows > 0 && group.shared.sqlBytes > 0);
  }
  assert.deepEqual(fixed.shared.misses, { record: 1, association: 1 });
  assert.equal(fixed.shared.counts.record.fallback, 1);
  assert.equal(fixed.shared.counts.provenance.fallback, 1);
  assert.equal(linked.shared.fallback, 0);
  assert.equal(linked.shared.counts.record.matched, 2);
  assert.equal(linked.session.counts.record.matched, 1);
  assert.equal(linked.session.counts.record.fallback, 1);
  assert.equal(linked.catalog.counts.record.fallback, 2);
  assert(linked.session.hits > 0);
  assert(opened > 0 && opened <= 3);
  assert.equal(
    linked.complete.counts.callers.matched + linked.complete.counts.callers['primary-only'],
    opened,
  );
}

function checkRun(file) {
  const rows = read(directory, file);
  const reference = read(archive, file);
  const history = file === 'history';
  const inventories = require('../qualification/evidence/comparison.json').rows;
  if (!history) assert.equal(reference.pop().events.length, 19);
  assert.deepEqual(
    rows.map((r) => r.index),
    history ? [3, 2, 1, 0] : [0, 1, 2],
  );
  assert.equal(rows.length, reference.length);
  assert.equal(new Set(rows.map((r) => r.revision)).size, rows.length);
  for (const [i, row] of rows.entries()) {
    const prior = reference[i];
    if (history) {
      assert.equal(row.revision, prior.revision);
      const inventory = inventories.find((r) => r.revision === row.revision);
      assert.equal(prior.publicId, inventory.public);
      assert.equal(row.pg.rows, inventory.lanes.records.n);
      assert.equal(row.pg.rows + inventory.lanes.associations.n, prior.preparation.count);
    } else assert.deepEqual(row.faults, controls);
    assert(
      row.pg.version &&
        row.pg.setupMs > 0 &&
        row.pg.bytes > 0 &&
        row.pg.rows > 0 &&
        row.primaryMs > 0,
    );
    assert(row.pg.rows <= prior.preparation.count);
    assert.deepEqual(Object.keys(row.prep), ['complete', 'catalog', 'shared']);
    for (const prep of Object.values(row.prep)) {
      assert.equal(prep.count, prior.preparation.count);
      assert.equal(prep.retained, prior.preparation.retained);
      assert(prep.ms > 0 && prep.addedBytes > 0 && prep.fileBytes > 0 && prep.archiveReads > 0);
    }
    const { shared } = row.prep;
    assert.equal(shared.scratchBytes, row.pg.rows * 8);
    assert(shared.manifestBytes > 0 && shared.manifestBytes <= shared.addedBytes);
    assert(Number.isSafeInteger(shared.dataBlocks) && shared.dataBlocks >= 0);
    assert.equal(shared.addedBytes === shared.manifestBytes, shared.dataBlocks === 0);
    if (i === 0) assert(shared.dataBlocks > 0);
    if (i === 1) assert.equal(shared.dataBlocks, 0, 'unchanged translation data must be reused');
    assert.equal(row.passes.length, 2);
    for (const pass of row.passes) checkPass(pass, prior);
    for (const group of ['fixed', 'linked'])
      for (const name of approaches)
        assert.deepEqual(row.passes[0][group][name].counts, row.passes[1][group][name].counts);
  }
  if (history) {
    const last = rows.at(-1).prep;
    assert(last.catalog.fileBytes < reference.at(-1).sidecarBytes / 10, 'catalog storage gate');
    assert(last.shared.fileBytes < last.complete.fileBytes);
  }
  for (const name of approaches) {
    const runs = rows.map((r) => r.passes[0].fixed[name]);
    const total = (key) => sum(runs.map((r) => r[key]));
    console.log(
      JSON.stringify({
        file,
        name,
        matched: total('matched'),
        fallback: total('fallback'),
        primaryOnly: total('primaryOnly'),
        bytes: rows.at(-1).prep[name === 'session' ? 'catalog' : name].fileBytes,
      }),
    );
  }
}
checkRun('cases');
checkRun('history');
