'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { canonical, verifyLocal, lines, digest } = require('./local.cjs');
const { distribution, witness } = require('../independent/report.cjs');

const trials = [2, 8, 25];
const summary = (xs) => distribution(xs);
const sum = (list, field) => list.reduce((s, x) => s + x[field], 0);
const groups = (list, field, fn) =>
  Object.fromEntries(
    [...new Set(list.map((x) => x[field]))].map((key) => [
      key,
      fn(list.filter((x) => x[field] === key)),
    ]),
  );
const observed = ({ transport, stats, ms, metrics }) => {
  const { sql, sets, rows, bytes } = transport;
  assert(Number.isFinite(ms) && ms > 0);
  for (const value of [sql, sets, rows, bytes]) assert(Number.isSafeInteger(value) && value >= 0);
  assert(sql > 0 && sql <= 400 && sets <= sql && rows <= 24000 && bytes <= 24 * 1024 * 1024);
  assert(stats.blocks <= 8192 && stats.decodedBytes <= 128 * 1024 * 1024);
  if (metrics)
    assert(
      metrics.items <= 48000 &&
        metrics.rows <= 24000 &&
        metrics.statements <= 400 &&
        metrics.bytes <= 24 * 1024 * 1024,
    );
  return {
    ms: Math.round(ms * 1000) / 1000,
    sql,
    sets,
    rows,
    bytes,
    blocks: stats.blocks,
    width: stats.maxWidth ?? 1,
  };
};
function expected(controls, windows, delay) {
  const checks = [];
  for (const [n, c] of controls.entries()) {
    const first = { label: 'window', hash: windows[n].answers[0], status: 'served' };
    if (delay === 2) {
      for (const item of c.entries) checks.push({ n, phase: 'full', item });
      checks.push({ n, phase: 'full', item: first });
    }
    if (n === 0 || n === controls.length - 1)
      for (const phase of ['first', 'repeat']) {
        for (const label of ['overview', 'modules'])
          checks.push({ n, phase, item: c.entries.find((e) => e.label === label) });
        checks.push({ n, phase, item: first });
        if (windows[n].answers.length > 1)
          checks.push({
            n,
            phase,
            item: { label: 'continued', hash: windows[n].answers[1], status: 'served' },
          });
      }
  }
  return checks;
}

function check(entries, checks) {
  assert.equal(entries.length, checks.length, 'incomplete sample');
  return entries.map(({ phase, n, item }, i) => {
    const want = checks[i];
    assert.equal(n, want.n);
    assert.equal(phase, want.phase);
    assert.equal(item.label, want.item.label);
    assert.equal(item.error, want.item.error, 'changed refusal');
    assert.equal(item.status, want.item.status, 'changed availability');
    assert.equal(item.hash, want.item.hash, 'wrong response');
    if (item.error) assert.equal(item.error, 'reader-limit');
    else assert.match(item.hash, /^[a-f0-9]{64}$/);
    return observed(item);
  });
}

function collect(dir, variant, pages) {
  const { fields } = canonical(path.join(__dirname, '../callers/results'));
  const sessions = lines(path.join(dir, 'sessions.jsonl'));
  const timers = [],
    pairs = [];
  for (const [id] of fields.repositories.entries()) {
    const controls = lines(path.join(dir, 'oracle-' + id + '.jsonl'));
    const windows = pages.filter((row) => row.id === id);
    assert.equal(controls.length, 10);
    for (const [n, c] of controls.entries()) {
      const pin = fields.pins.find((x) => x.id === id && x.n === n);
      assert.equal(c.n, n);
      assert.equal(c.plan.snapshotId, pin.snapshot);
      assert.equal(witness(c.entries), pin.answers);
    }
    for (const delay of trials) {
      const checks = expected(controls, windows, delay);
      const timed = ['scalar', variant].map((arm) => {
        const runs = sessions.filter((r) => r.id === id && r.arm === arm && r.delay === delay);
        assert.equal(runs.length, 1);
        assert.equal(runs[0].code, 0);
        const rows = lines(path.join(dir, 'traces', [id, delay, arm].join('-') + '.jsonl'));
        for (const r of rows) assert(r.id === id && r.delay === delay && r.arm === arm);
        const { baseline, setup } = rows.shift();
        const { end } = rows.pop();
        assert(setup > 0 && baseline.length === 9 && end.length === 9);
        timers.push({ id, delay, arm, setup, baseline, end, elapsedMs: runs[0].elapsedMs });
        const values = check(
          rows.flatMap(({ n, phase, entries }) => entries.map((item) => ({ n, phase, item }))),
          checks,
        );
        assert(
          values.every((x) =>
            arm === 'scalar' ? x.sets === 0 : x.sets > 0 && x.width >= 2 && x.width <= 32,
          ),
        );
        return values;
      });
      for (const [j, { n, phase, item }] of checks.entries()) {
        const { label, status, error, hash } = item;
        pairs.push({
          id,
          delay,
          n,
          phase,
          label,
          status,
          error,
          hash,
          scalar: timed[0][j],
          candidate: timed[1][j],
        });
      }
    }
  }
  assert.equal(sessions.length, timers.length);
  return { timers, pairs };
}

function profile(list) {
  const totals = Object.fromEntries(
    ['sql', 'sets', 'rows', 'bytes', 'blocks'].map((k) => [k, sum(list, k)]),
  );
  return {
    ...totals,
    maxWidth: Math.max(...list.map((x) => x.width)),
    queries: summary(list.map((x) => x.sql)),
    ms: summary(list.map((x) => x.ms)),
  };
}
function compare(list) {
  const ok = list.filter((x) => x.hash);
  const blocked = list.filter((x) => x.error);
  const both = (rows) => ({
    scalar: profile(rows.map((x) => x.scalar)),
    candidate: profile(rows.map((x) => x.candidate)),
  });
  return {
    matched: ok.length,
    refused: blocked.length,
    ...both(ok),
    ...(blocked.length ? { failures: both(blocked) } : {}),
  };
}
function report({ timers, pairs }) {
  const full = pairs.filter((r) => r.phase === 'full');
  const result = compare(full);
  const { scalar, candidate } = result;
  const byDelay = groups(timers, 'delay', (runs) =>
    groups(runs, 'arm', (r) => ({
      calibration: summary(r.flatMap((x) => [...x.baseline, ...x.end])),
      setupMs: summary(r.map((x) => x.setup)),
      elapsedMs: r.reduce((s, x) => s + x.elapsedMs, 0),
    })),
  );
  const breakdown = (items) =>
    groups(items, 'label', (xs) => ({
      n: xs.length,
      scalar: summary(xs.map((x) => x.scalar.ms)),
      candidate: summary(xs.map((x) => x.candidate.ms)),
      scalarSQL: summary(xs.map((x) => x.scalar.sql)),
      candidateSQL: summary(xs.map((x) => x.candidate.sql)),
    }));
  return {
    responses: digest(pairs.map(({ scalar, candidate, ...key }) => key)),
    full: result,
    // Preserve the registered gate above. These two sensitivity cuts
    // include refusals or replace all unpaged callers with first windows.
    includingRefusals: {
      scalar: profile(full.map((r) => r.scalar)),
      candidate: profile(full.map((r) => r.candidate)),
    },
    firstWindowsOnly: compare(full.filter((r) => r.label !== 'callers')),
    firstOverview: compare(full.filter((r) => r.label === 'overview' && r.n === 0)),
    byKind: breakdown(full.filter((x) => x.hash)),
    byHistory: groups(full, 'id', compare),
    calibrationMs: byDelay,
    selected: groups(
      pairs.filter((x) => x.phase !== 'full'),
      'delay',
      (r) => ({ overall: compare(r), byPhase: groups(r, 'phase', compare), byKind: breakdown(r) }),
    ),
    faster: candidate.sql < scalar.sql && candidate.ms.p95 < scalar.ms.p95,
    interactive: candidate.ms.p95 <= 200 && candidate.ms.p99 <= 500,
  };
}

function publish(local, net, variant, out, attestation) {
  assert(['batch', 'evidence'].includes(variant));
  const { pages, proof } = verifyLocal(
    local,
    attestation ? JSON.parse(fs.readFileSync(attestation, 'utf8')) : undefined,
  );
  const data = collect(net, variant, pages);
  const results = report(data);
  fs.mkdirSync(out, { recursive: true });
  for (const [file, value] of Object.entries({
    local: proof,
    network: results,
    timers: data.timers,
  })) {
    fs.writeFileSync(
      path.join(out, variant + '-' + file + '.json'),
      JSON.stringify(value, null, 2) + '\n',
      { flag: 'wx' },
    );
  }
  fs.writeFileSync(
    path.join(out, variant + '-pages.jsonl'),
    pages.map((r) => JSON.stringify(r)).join('\n') + '\n',
    { flag: 'wx' },
  );
  fs.writeFileSync(
    path.join(out, variant + '-requests.jsonl'),
    data.pairs.map((row) => JSON.stringify(row)).join('\n') + '\n',
    { flag: 'wx' },
  );
}
module.exports = { report, collect, check, publish };
if (require.main === module) publish(...process.argv.slice(2));
