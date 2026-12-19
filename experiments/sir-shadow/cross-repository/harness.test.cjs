'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { targets, classify } = require('./inputs.cjs');
const { comparePrefix } = require('./wire.cjs');
const { compare } = require('./verify.cjs');
const { collect } = require('./run.cjs');
const { summarize, distribution } = require('./report.cjs');

const plans = targets(fs.readFileSync(path.join(__dirname, 'targets.txt'), 'utf8'));
const digest = (data) => createHash('sha256').update(data).digest('hex');
test('manifest accepts only full pinned GitHub names and rejects aliases and duplicate histories', () => {
  const pin = 'c'.repeat(40);
  for (const sample of [
    '',
    'org/code main',
    '../repo ' + pin,
    'x/y/z ' + pin,
    'x/y;echo ' + pin,
    'x/y ' + pin + '\nX/Y ' + pin,
  ])
    assert.throws(() => targets(sample));
  assert.deepEqual(targets('team/example-2 ' + pin + '\n'), [
    { repository: 'team/example-2', tip: pin },
  ]);
});
test('byte and inventory changes have different invalidation boundaries', () => {
  const row = (body, config, extra, previous, repository = 'o/a') => {
    const files = [
      { path: 'a.tsx', bytes: Buffer.from(body) },
      { path: 'package.json', bytes: Buffer.from(config) },
    ];
    const x = {
      files,
      origin: { repository },
      workspaceRoots: [],
      inventoryPaths: [...files.map((f) => f.path), ...extra],
    };
    return classify(x, {}, previous);
  };
  const initial = row('é\n', '{}', []),
    next = (s, c, p) => row(s, c, p, initial.state).row;
  assert.equal(initial.row.kind, 'seed');
  assert.equal(initial.row.lines, 1);
  assert.equal(initial.row.bytes, 5);
  assert.equal(next('é\n', '{}', []).kind, 'unchanged');
  assert.equal(next('é\n', '{}', ['notes.md']).kind, 'inventory');
  assert.equal(next('é\n', '{ }', []).changedConfigs, 1);
  assert.equal(next('e\n', '{}', []).changedSources, 1);
  assert.notEqual(row('é\n', '{}', [], undefined, 'o/b').row.problem, initial.row.problem);
});
test('the wire diagnostic moves only the revision key and preserves every suffix byte', (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'wire-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'bytes');
  const header = {
    schemaVersion: 'v',
    analysisMode: 'static',
    ontology: { v: 'a' },
    sourceRevisionId: 'r',
  };
  const records = ['Å'.repeat(300000), { b: 0, a: 1 }];
  const bytes = JSON.stringify({ ...header, records });
  const expected = JSON.stringify({
    schemaVersion: 'v',
    sourceRevisionId: 'r',
    analysisMode: 'static',
    ontology: { v: 'a' },
    records,
  });
  const parts = [];
  fs.writeFileSync(file, bytes);
  const proof = comparePrefix(file, header, (chunk) => parts.push(Buffer.from(chunk)));
  assert.equal(proof.original, digest(bytes));
  assert.equal(proof.producerOrder, digest(expected));
  assert.notEqual(proof.original, proof.producerOrder);
  assert.equal(Buffer.concat(parts).toString(), expected);
  fs.writeFileSync(file, bytes.replace('"b":0', '"b":1'));
  assert.notEqual(comparePrefix(file, header).producerOrder, digest(expected));
  assert.throws(
    () => comparePrefix(file, { ...header, sourceRevisionId: 'z' }),
    /unexpected wire prefix/,
  );
});
test('nearest-rank measurements include cold starts and the slowest small-sample observation', () => {
  assert.deepEqual(distribution([4, 1, 3, 2]), { sum: 10, p50: 2, p95: 4, max: 4 });
});

test('recorded histories reject missing, stale and altered observations in either process', () => {
  const zero = '0'.repeat(64);
  let reused = 0,
    edited = 0;
  for (const [id, pin] of plans.entries()) {
    const data = collect(path.join(__dirname, 'results', String(id)));
    const n = 10;
    const valid = summarize(pin, n, data);
    assert.equal(valid.count, n);
    // Treat a byte difference as a separate strict failure, even if the
    // producer-order stream and the complete semantic witness still agree.
    const wireChange = structuredClone(data);
    const wire = wireChange.wire[0];
    const hadDifference = wire.digest !== data.cold[0].digest;
    wire.original = wire.digest = wire.readback = hadDifference ? data.cold[0].digest : zero;
    assert.equal(
      compare(pin, n, wireChange).rawMismatches,
      valid.rawMismatches + (hadDifference ? -1 : 1),
    );
    // A very slow repetition must fail the directional two-trial test.
    if (valid.edits) {
      const slower = structuredClone(data);
      const j = data.inputs.findIndex((r) => !['seed', 'unchanged'].includes(r.kind));
      slower.second[j].ms += valid.changed.fullMs.sum + 1;
      assert.equal(summarize(pin, n, slower).faster, false);
    }
    const bad = (mutate) => {
      const copy = structuredClone(data);
      mutate(copy);
      assert.throws(() => compare(pin, n, copy));
    };
    bad((x) => x.inputs.reverse());
    bad((x) => x.cold.pop());
    bad((x) => (x.inputs[0].repository += '-wrong'));
    bad((x) => (x.inputs[1].parent = x.inputs[1].revision));
    bad((x) => (x.inputs[0].selection = ''));
    bad((x) => (x.wire[1].proof.snapshotId = x.wire[0].proof.snapshotId));
    bad((x) => (x.wire[1].binding = x.wire[0].binding));
    bad((x) => (x.wire[0].inputScope = zero));
    bad((x) => (x.wire[0].readback = zero));
    bad((x) => (x.wire[0].producerOrder = zero));
    bad((x) => (x.wire[0].evidence.digest = zero));
    bad((x) => x.wire[0].factWitness.n++);
    bad((x) => (x.wire[0].proof.excerpts = zero));
    bad((x) => (x.cold[0].calls.jena = 0));
    bad((x) => (x.cold[0].calls.analyses = 1));
    bad((x) => delete x.wire[0].calls.schemas);
    for (const lane of Object.keys(data.cold[0].proof.lanes))
      bad((x) => (x.wire[0].proof.lanes[lane].digest = zero));
    for (const trial of ['first', 'second']) {
      bad((x) => x[trial][0].proof.lanes.records.n++);
      bad((x) => x[trial][0].calls.admissions++);
      bad((x) => x[trial][0].metrics.replay.positions.resident++);
      bad((x) => (x[trial + '-writer'][0].indexRoot = zero));
      bad((x) => (x[trial + '-writer'][0].reuse = true));
      for (const row of data[trial].slice(1)) {
        const i = row.index;
        if (row.kind === 'rebind') {
          reused++;
          bad((x) => x[trial + '-writer'][i].built++);
          bad((x) => x[trial][i].calls.bodies++);
          bad((x) => (x[trial][i].basis = x.inputs[i].revision));
        } else {
          edited++;
          bad((x) => x[trial][i].metrics.validation.checkedFacts++);
          bad((x) => x[trial][i].metrics.replay.visited++);
        }
      }
    }
  }
  assert(reused > 0 && edited > 0);
});

test('file-key diagnostics cover exactly the non-seed complete body rebuilds', () => {
  const results = path.join(__dirname, 'results');
  const observed = fs
    .readFileSync(path.join(results, 'cache.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse);
  const expected = plans.flatMap((_, i) =>
    collect(path.join(results, String(i)))['first-writer'].filter(
      (r) => r.index > 0 && r.visited > 0 && r.visited === r.built,
    ),
  );
  assert.equal(observed.length, expected.length);
  for (const [j, row] of observed.entries()) {
    assert.equal(row.revision, expected[j].revision);
    assert.equal(row.index, expected[j].index);
    assert.equal(row.writerBuilt, expected[j].built);
    assert(row.formatChangedBodies <= row.unchangedSourceBodies);
    assert(row.unchangedSourceBodies <= row.built + row.reused);
    assert(row.bodyFiles >= row.newOwners);
    for (const n of Object.values(row.changes))
      assert(n >= 0 && n <= row.bodyFiles - row.newOwners);
  }
});
