'use strict';
// Run after the integration verifier. Bind the new receipts to the frozen
// worker identities, evidence and previous qualification, independent of SQL.
const fs = require('node:fs');
const { hash } = require('node:crypto');
const assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const dir = process.argv[2] ?? __dirname + '/results';
const prior = __dirname + '/../integration/results';
function rows(file, folder = dir) {
  return fs
    .readFileSync(folder + '/' + file, 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
}
function index(folder) {
  const byKey = new Map();
  function add(id, n, active, worker) {
    const key = [id, n, active].join('/');
    assert(!byKey.has(key));
    byKey.set(key, worker);
  }
  for (const p of rows('pins.jsonl', folder)) add(p.id, p.n, false, p.worker);
  for (const p of rows('controls.jsonl', folder)) add(p.id, 0, true, p.positive);
  return byKey;
}
const histories = rows('pins.jsonl');
const [recovery] = rows('recovery.json');
assert(!Object.hasOwn(recovery.relations, 'delivery'), 'offline binding table present');
let answers = 0;
function compareApp(app, reference) {
  assert.deepEqual(app.http, reference.http);
  assert.deepEqual(app.live, reference.live);
  assert.equal(app.questions.length, reference.questions.length);
  for (const [i, question] of app.questions.entries()) {
    const [label, status] = question;
    const [response, wire, set] = question.slice(7, 10);
    const previous = reference.questions[i];
    assert.equal(label, previous[0]);
    assert.equal(status === 'unserved', previous[1] === 'unserved');
    if (status === 'unserved') continue;
    assert.equal(response, previous[7]);
    // The integration checker separately compares both arms on this run.
    // Only raw record and provenance sets may differ in order across runs.
    if (['records', 'provenance'].includes(label)) {
      assert.match(set, /^[0-9a-f]{64}$/);
      assert.equal(set, previous[9]);
    } else assert.equal(wire, previous[8], label);
    answers++;
  }
}
const previous = rows('pins.jsonl', prior);
for (const [i, h] of histories.entries()) compareApp(h.structural.app, previous[i].structural.app);

const old = index(prior),
  fresh = index(dir);
const receipts = rows('publications.jsonl'),
  [sizes] = rows('native.json');
assert.equal(receipts.length, pins.length * 11);
assert.equal(sizes.verified, receipts.length);
assert.equal(sizes.publications, receipts.length);
assert.equal(sizes.revoked, pins.length * 2);
assert(sizes.bytes > sizes.indexes && sizes.indexes > 0 && sizes.grants > 0);
for (const p of receipts) {
  const key = [p.id, p.n, p.positive].join('/');
  const worker = fresh.get(key),
    baseline = old.get(key);
  assert(worker && baseline);
  compareApp(worker.app, baseline.app);
  fresh.delete(key);
  old.delete(key);
  for (const k of [
    'snapshot',
    'structural',
    'lanes',
    'artifactsChecked',
    'proof',
    'eligibility',
    'phase',
    'artifactBytes',
  ])
    assert.deepEqual(worker[k], baseline[k], key + ' changed ' + k);
  assert.equal(p.revision, histories[p.id * 10 + p.n].revision);
  assert.equal(worker.snapshot, p.snapshot);
  assert.equal(p.mode, p.positive ? 'publish' : 'retain');
  assert.equal(p.ordered, hash('sha256', JSON.stringify(worker.lanes)));
  assert.equal(p.readable, true);
  assert.equal(p.retained.n, worker.proof.count);
  assert.match(p.retained.digest, /^[0-9a-f]{64}$/);
  assert.equal(worker.supplementBytes, p.bytes);
  assert(p.bytes > 0 && p.newRows.records > 0 && p.newRows.facts > 0);
  assert(p.prepareMs >= 0 && p.writeMs >= 0);
  if (!p.positive) assert(p.stageMs >= 0);
  if (!p.n)
    assert.deepEqual(p.faults, {
      stale: true,
      uncommitted: true,
      duplicate: true,
      conflicting: true,
      rollback: true,
    });
  else assert.equal(p.faults, undefined);
}
assert.equal(old.size, 0);
assert.equal(fresh.size, 0);
const sum = (list, f) => list.reduce((v, r) => v + f(r), 0);
function distribution(values) {
  const v = values.sort((a, b) => a - b);
  return {
    total: sum(v, (x) => x),
    p50: v[Math.ceil(0.5 * v.length) - 1],
    p95: v[Math.ceil(0.95 * v.length) - 1],
    max: v.at(-1),
  };
}
const historical = receipts.filter((p) => !p.positive);
const stageMs = distribution(historical.map((p) => p.stageMs));
console.log(
  JSON.stringify(
    {
      sizes,
      unchangedIdentities: receipts.length,
      matchingServedAnswers: answers,
      faultTrials: receipts.filter((p) => p.faults).length,
      stageMs,
      prepareMs: distribution(receipts.map((p) => p.prepareMs)),
      writeMs: distribution(receipts.map((p) => p.writeMs)),
      historyBytes: sum(historical, (p) => p.bytes),
      allBytes: sum(receipts, (p) => p.bytes),
      previousHistoryBytes: sum(previous, (p) => p.worker.supplementBytes),
      previousAllBytes: sum([...index(prior).values()], (p) => p.supplementBytes),
    },
    null,
    2,
  ),
);
