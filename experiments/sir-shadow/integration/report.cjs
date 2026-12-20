'use strict';
// Post-process private logs. No source, tokens, cursor values, signing keys,
// local paths, raw SQL, grant IDs or artifact payloads leave the lab.
const fs = require('node:fs'),
  assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const { compare } = require('./compare.cjs');
const [root, dest] = process.argv.slice(2);
const read = (file) => fs.readFileSync(root + '/' + file, 'utf8').trim();
const rows = (file) =>
  read(file)
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map(JSON.parse);
function at(list, n) {
  const row = list[n];
  assert.equal(row.n, n);
  return row;
}
const ms = (x) => Math.round(x * 100) / 100;
function question(left, right, status) {
  assert.equal(left.label, right.label);
  const item = (x) => [
    x.error ?? x.status,
    x.hash ?? null,
    x.semantic ?? null,
    ms(x.ms),
    x.metrics?.statements ?? null,
  ];
  return [left.label, status, ...item(left), ...item(right)];
}
function paired(row) {
  const { primary: a, shadow: b } = row;
  assert.deepEqual(a.http, b.http);
  assert.equal(a.current, b.current);
  assert.equal(a.stale, b.stale);
  assert.deepEqual(a.live, b.live);
  const controls = compare(a.entries, b.entries);
  assert.deepEqual(controls, row.compared);
  const questions = controls.map(({ status }, i) => question(a.entries[i], b.entries[i], status));
  return {
    snapshot: row.snapshot,
    current: a.current,
    stale: a.stale,
    http: a.http,
    live: a.live,
    gaps: a.gap && [a.gap, b.gap],
    questions,
  };
}
function browser(arm) {
  const folder = 'browser-' + arm + '/';
  const historical = rows(folder + 'server.log').filter((r) => r.historical);
  const controls = read(folder + 'flows.log').split('\n');
  const statuses = read(folder + 'withheld.log').split('\n');
  assert.equal(controls.length, pins.length);
  assert.equal(statuses.length, 2 * pins.length);
  for (let i = 0; i < controls.length; i++) {
    assert.equal(controls[i], i + ' ' + pins[i].tip + ' opened paged selected references returned');
    assert.equal(statuses[i * 2], i + ' withheld');
    assert.equal(statuses[i * 2 + 1], i + ' eligible inspected');
  }
  assert.equal(historical.length, pins.length * 10);
  for (const row of historical) assert.equal(row.arm, arm);
  return historical.map(({ id, n, source }) => ({ id, n, source }));
}
const primary = browser('primary'),
  shadow = browser('shadow');
assert.deepEqual(primary, shadow);
const audit = JSON.parse(read('audit.json')),
  reopened = JSON.parse(read('reopen.json'));
const workers = rows('worker.log'),
  snapshots = [],
  experiments = [],
  faultTrials = [];
assert.equal(audit.pins, 10 * pins.length);
assert.equal(workers.length, pins.length);
assert.equal(reopened.results.length, pins.length * 11);
function snapshot(id, n, positive, job, receipt) {
  assert.equal(job.snapshot, receipt.snapshot);
  assert.equal(job.revision, receipt.revision);
  if (receipt.ordered) assert.deepEqual(receipt.ordered, job.lanes);
  const matched = reopened.results.filter(
    (y) => y.id === id && y.n === n && y.positive === positive,
  );
  assert.equal(matched.length, 1);
  const [replay] = matched;
  assert.equal(replay.snapshot, job.snapshot);
  assert.equal(job.retained, receipt.proof.count);
  assert.equal(replay.artifacts, job.artifactsChecked.length);
  const {
    state,
    failure,
    files,
    authorizations,
    structural,
    active,
    snapshot,
    ms,
    lanes,
    eligibility,
    phase,
    artifactsChecked,
    historical,
  } = job;
  return {
    state,
    failure,
    files,
    authorizations,
    structural,
    active,
    snapshot,
    ms,
    lanes,
    eligibility,
    phase,
    artifactsChecked,
    historical,
    proof: receipt.proof,
    supplementBytes: replay.bytes,
    artifactBytes: replay.artifactBytes,
  };
}
for (const [id, pin] of pins.entries()) {
  const log = (name) => rows(name + '-' + id + '.jsonl');
  const limits = log('limits');
  const jobs = log('job'),
    control = log('control'),
    receipts = log('audit'),
    results = log('paired'),
    oracle = log('oracle'),
    windows = log('windows');
  const ingest = rows('ingest-' + id + '.log');
  // The independent writer injects faults once, before the first publication.
  const blocks = ingest.filter((x) => x.failures === undefined);
  for (const x of ingest) if (x.failures) faultTrials.push({ id, failures: x.failures });
  assert.equal(results.length, 20);
  for (const list of [jobs, control, receipts, oracle, blocks]) assert.equal(list.length, 10);
  assert.equal(windows.length, receipts.filter((r) => r.callers).length);
  const [active] = log('active'),
    [bound] = log('bound'),
    [live] = log('live');
  assert.equal(active.snapshot, live.snapshot);
  const positive = snapshot(id, 0, true, active, bound);
  assert.equal(workers[id].repository, pin.repository);
  experiments.push({
    id,
    ...workers[id],
    limits,
    positive: {
      ...positive,
      base: bound.base,
      gapOnly: bound.gapOnly,
      added: bound.added,
      extraEvidence: bound.extraEvidence,
      app: paired(live),
    },
  });
  for (let n = 0; n < 10; n++) {
    const c = at(control, n),
      record = at(receipts, n),
      job = at(jobs, n);
    const ref = at(oracle, n),
      file = at(blocks, n),
      a = at(results, n),
      b = at(results.slice(10), n);
    assert.equal(a.worker, false);
    assert.equal(b.worker, true);
    assert.equal(record.base, c.snapshot);
    assert.equal(record.original, c.digest);
    assert.deepEqual(ref.original, { digest: c.digest, encoded: c.encoded });
    for (const rev of [file.revision, ref.plan.revision, job.revision, a.revision, b.revision])
      assert.equal(c.revision, rev);
    assert.equal(c.snapshot, ref.plan.snapshotId);
    assert.equal(a.snapshot, c.snapshot);
    assert.equal(b.snapshot, job.snapshot);
    assert.equal(record.proof.count, c.retained);
    assert.equal(c.retained, job.retained);
    assert.deepEqual(a.baseline, compare(ref.entries, a.shadow.entries));
    const baseline = a.baseline.filter((x) => x.status !== 'exact');
    const window = windows.find((x) => x.n === n);
    if (record.callers) {
      assert.equal(window.snapshot, job.snapshot);
      // The control also reports its own timing and witness counts. The
      // complete response digest includes the witnesses in their original order.
      for (const k of [
        'response',
        'sites',
        'callers',
        'candidates',
        'order',
        'evidence',
        'citations',
      ])
        assert.deepEqual(window[k], record.callers[k], k);
    } else assert(!window);
    const response = primary[id * 10 + n];
    assert.equal(response.id, id);
    assert.equal(response.n, n);
    const { digest, encoded, checkpoints, admitMs, publishMs } = c;
    const { kind, prepareMs, written, aux, manifest } = file;
    snapshots.push({
      id,
      n,
      revision: c.revision,
      structural: { digest, encoded, checkpoints, admitMs, publishMs, baseline, app: paired(a) },
      shadow: {
        kind,
        verifyMs: record.ms,
        prepareMs: ms(prepareMs),
        publishMs: ms(file.publishMs),
        written,
        aux,
        manifest,
      },
      worker: { ...snapshot(id, n, false, job, record), app: paired(b) },
      source: response.source,
      callerControl: record.callers,
      window,
    });
  }
}
const { supplement: excludedScratch, ...relations } = audit.relations;
const recovery = {
  pins: audit.pins,
  faultTrials,
  inventory: audit.inventory,
  relations,
  primary: reopened.primary,
  revoked: reopened.revoked,
  historicalPerArm: primary.length,
  browserJourneysPerArm: pins.length * 3,
};
fs.mkdirSync(dest, { mode: 0o700 });
function save(name, lines) {
  fs.writeFileSync(dest + '/' + name, lines.map((r) => JSON.stringify(r) + '\n').join(''), {
    flag: 'wx',
  });
}
save('pins.jsonl', snapshots);
save('controls.jsonl', experiments);
save('recovery.json', [recovery]);
