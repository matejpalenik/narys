'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { pins } = require('../independent/worker.cjs');
const { distribution } = require('../independent/report.cjs');
const lines = (s) => s.trim().split('\n').filter(Boolean).map(JSON.parse);
const total = (list, field) => list.reduce((sum, row) => sum + row[field], 0);
const previous = path.join(__dirname, '../independent/results/after');
const max = {
  statements: 400,
  rows: 24000,
  bytes: 24 * 1024 * 1024,
  items: 48000,
  blocks: 8192,
  decoded: 128 * 1024 * 1024,
  elapsedMs: 10000,
};
function compare(reference, actual, limit) {
  assert.equal(reference.n, actual.n);
  assert.equal(Number(reference.id), actual.id);
  assert.equal(reference.plan.snapshotId, actual.snapshotId);
  assert.equal(reference.plan.callee, actual.targetId);
  const control = reference.direct;
  for (const field of [
    'response',
    'order',
    'candidates',
    'callers',
    'sites',
    'evidence',
    'citations',
  ]) {
    assert.notEqual(control[field], undefined);
    assert.equal(actual[field], control[field], field + ' differs');
  }
  assert.equal(actual.pages.length, Math.max(1, Math.ceil(control.candidates / limit)));
  for (const page of actual.pages)
    for (const [field, cap] of Object.entries(max))
      assert(page[field] >= 0 && page[field] <= cap, field + ' outside budget');
}
function sample(rows) {
  const pages = rows.flatMap((r) => r.pages);
  return {
    requests: rows.length,
    pages: pages.length,
    staleRejected: total(rows, 'stale'),
    setupMs: distribution(rows.filter((r) => !r.n).map((r) => r.setupMs)),
    firstMs: distribution(rows.map((r) => r.pages[0].ms)),
    allPagesMs: distribution(rows.map((r) => total(r.pages, 'ms'))),
    independentCitationMs: distribution(rows.map((r) => r.proofMs)),
    ...Object.fromEntries(
      ['ms', 'payload', ...Object.keys(max)].map((k) => [k, distribution(pages.map((r) => r[k]))]),
    ),
  };
}
function session(lab, id, name, control) {
  const dir = fs.mkdtempSync(path.join(lab, 'caller-client-'));
  for (const f of ['w' + id + '.json', 'verify.pem'])
    fs.copyFileSync(path.join(lab, f), path.join(dir, f));
  const coords = control.map(({ n, plan }) => ({
    n,
    snapshotId: plan.snapshotId,
    targetId: plan.callee,
  }));
  const start = performance.now();
  const r = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=7850',
      '--import',
      './apps/worker/node_modules/tsx/dist/loader.mjs',
      require.resolve('./replay.cjs'),
      dir,
      id,
    ],
    {
      input: JSON.stringify(coords),
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        NARYS_SHADOW_BATCH: process.env.NARYS_SHADOW_BATCH,
      },
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64000000,
    },
  );
  const elapsedMs = performance.now() - start;
  const prefix = path.join(lab, name + '-' + id);
  fs.writeFileSync(prefix + '.jsonl', r.stdout, { flag: 'wx' });
  fs.writeFileSync(prefix + '.err', r.stderr, { flag: 'wx' });
  assert.equal(r.status, 0, 'caller reader exit ' + name + '-' + id);
  const rows = lines(r.stdout);
  assert.equal(rows.length, control.length);
  return { elapsedMs, rows };
}
function run(lab) {
  const read = (f) => lines(fs.readFileSync(path.join(lab, f), 'utf8'));
  const baseline = lines(fs.readFileSync(path.join(previous, 'pins.jsonl'), 'utf8'));
  const current = read('results/pins.jsonl');
  const summary = JSON.parse(fs.readFileSync(path.join(lab, 'results/summary.json'), 'utf8'));
  const recovery = summary.recoverability.callerRecovery;
  assert(
    recovery?.damagedRootRejected &&
      recovery.resumeAfterRevocation &&
      recovery.restored &&
      recovery.smallerWindow,
  );
  assert.equal(current.length, pins.length * 10);
  assert.equal(baseline.length, current.length);
  const rows = [],
    runs = [[], []],
    repositories = [];
  const selected = read('results/windows.jsonl');
  assert.equal(selected.length, pins.length);
  for (const [id, pin] of pins.entries()) {
    const control = read('oracle-' + id + '.jsonl');
    const storage = read('ingest-' + id + '.log').filter((r) => r.n !== undefined);
    assert.equal(control.length, 10);
    assert.equal(storage.length, 10);
    const processes = [];
    for (const [round, results] of runs.entries()) {
      const { rows: got, elapsedMs } = session(lab, id, 'callers' + round, control);
      for (const [n, answer] of got.entries()) {
        compare(control[n], answer, 8);
        if (n) assert.equal(answer.stale, Number(got[n - 1].pages.length > 1));
        results.push(answer);
      }
      processes.push(elapsedMs);
    }
    for (const [n, oracle] of control.entries()) {
      const i = id * 10 + n,
        r = current[i],
        old = baseline[i];
      for (const field of [
        'id',
        'n',
        'revision',
        'snapshot',
        'ordered',
        'evidence',
        'verified',
        'retained',
        'core',
        'answers',
        'served',
        'limit',
        'invalid',
      ])
        assert.equal(r[field], old[field], field);
      assert.equal(r.id, id);
      assert.equal(r.n, n);
      assert.equal(r.snapshot, oracle.plan.snapshotId);
      assert.equal(storage[n].revision, r.revision);
      const idx = storage[n].callerIndex;
      assert(idx.count >= oracle.direct.candidates);
      assert.equal(r.compatibility - old.compatibility, idx.bytes);
      const singles = oracle.entries.filter((e) => e.label === 'callers');
      assert.equal(singles.length, 1);
      const [single] = singles;
      if (single.hash) assert.equal(single.hash, oracle.direct.response);
      else assert.equal(single.error, 'reader-limit');
      assert.equal(r.limit, Number(!single.hash));
      assert.equal(r.invalid, 0);
      rows.push({
        ...r,
        expected: oracle.entries.length,
        otherMatches: r.served - Number(!!single.hash),
        unpaged: single.status ?? single.error,
        index: idx,
        full: oracle.direct,
        repeats: runs.map((set) => {
          const x = set[i];
          return {
            response: x.response,
            order: x.order,
            citations: x.citations,
            pages: x.pages.length,
            stale: x.stale,
            maxStatements: Math.max(...x.pages.map((p) => p.statements)),
            ms: total(x.pages, 'ms'),
            proofMs: x.proofMs,
          };
        }),
      });
    }
    const items = rows.slice(-10);
    repositories.push({
      repository: pin.repository,
      tip: pin.tip,
      processMs: processes,
      sites: total(
        items.map((r) => r.full),
        'sites',
      ),
      previouslyRefused: total(items, 'limit'),
      indexBytes: total(
        items.map((r) => r.index),
        'bytes',
      ),
      sessions: runs.map((r) => sample(r.slice(-10))),
    });
    console.log(pin.repository, items.length, 'matched in each caller session');
  }
  const expected = total(rows, 'expected');
  const matched =
    total(rows, 'otherMatches') +
    rows.filter(
      (r) =>
        r.repeats.length === 2 &&
        r.repeats.every(
          (x) =>
            x.response === r.full.response &&
            x.order === r.full.order &&
            x.citations === r.full.citations,
        ),
    ).length;
  assert.equal(matched, expected);
  const result = {
    scope: 'shadow direct caller windows only',
    limit: 8,
    commits: rows.length,
    unpaged: { served: total(rows, 'served'), refused: total(rows, 'limit') },
    withCallerWindows: { matched, expected },
    ...Object.fromEntries(
      [
        'callers',
        'candidates',
        'sites',
        'evidence',
        'contributions',
        'bindings',
        'qualifiers',
        'bases',
        'operations',
      ].map((k) => [
        k,
        total(
          rows.map((r) => r.full),
          k,
        ),
      ]),
    ),
    index: {
      entries: total(
        rows.map((r) => r.index),
        'count',
      ),
      blocks: total(
        rows.map((r) => r.index),
        'blocks',
      ),
      bytes: total(
        rows.map((r) => r.index),
        'bytes',
      ),
      manifestDelta: total(rows, 'manifest') - total(baseline, 'manifest'),
    },
    sessions: runs.map(sample),
    recovery,
    repositories,
  };
  fs.writeFileSync(path.join(lab, 'results/callers.json'), JSON.stringify(result, null, 2) + '\n', {
    flag: 'wx',
  });
  fs.writeFileSync(
    path.join(lab, 'results/callers.jsonl'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    { flag: 'wx' },
  );
}
module.exports = { compare };
if (require.main === module) run(process.argv[2]);
