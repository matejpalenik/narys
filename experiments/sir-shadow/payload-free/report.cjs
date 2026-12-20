'use strict';
// Preserve only measurements, digests and control outcomes. Private HTTP
// envelopes, user and credential data stay in the disposable trial.
const { hash } = require('node:crypto');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const root = process.env.OUTPUT;
const dest = root + '/results';
const text = (f) => fs.readFileSync(root + '/' + f, 'utf8').trim();
const get = (f) => JSON.parse(text(f + '.json'));
const list = (f) =>
  text(f)
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map(JSON.parse);
function web(arm) {
  const sub = arm + '/browser-' + arm + '/';
  const history = list(sub + 'server.log').filter((r) => r.historical);
  const walkthroughs = text(sub + 'flows.log').split('\n');
  const visibility = text(sub + 'withheld.log').split('\n');
  assert.equal(history.length, 10 * pins.length);
  assert.equal(walkthroughs.length, pins.length);
  assert.equal(visibility.length, pins.length * 2);
  for (const [i, pin] of pins.entries()) {
    assert.equal(walkthroughs[i], i + ' ' + pin.tip + ' opened paged selected references returned');
    assert.equal(visibility[2 * i], i + ' withheld');
    assert.equal(visibility[2 * i + 1], i + ' eligible inspected');
  }
  return history.map((row) => {
    assert.equal(arm, row.arm);
    return [row.id, row.n, row.source];
  });
}
function evidence(row) {
  const { id, n, revision, snapshot, worker, positive, observed: x, limit } = row;
  const { http, live, gap, current, stale, entries } = x;
  const answers = entries.map((e) => [
    e.label,
    e.error ?? e.status,
    ['records', 'provenance'].includes(e.label) ? e.semantic : e.hash,
  ]);
  const result = hash(
    'sha256',
    JSON.stringify([
      id,
      n,
      revision,
      snapshot,
      worker,
      positive,
      current,
      stale,
      http,
      live,
      gap,
      answers,
    ]),
  );
  return {
    result,
    unordered: entries
      .filter((e) => ['records', 'provenance'].includes(e.label))
      .map((e) => e.hash),
    ms: entries.map((e) => Math.round(e.ms * 100) / 100),
    limit,
  };
}
function report(checks, publications) {
  const primary = web('primary');
  assert.deepEqual(primary, web('shadow'));
  const snapshots = [];
  for (const id of pins.keys()) {
    const read = (arm) => list(arm + '/measured-' + id + '.jsonl');
    const left = read('primary'),
      right = read('shadow'),
      offline = list('inventory-' + id + '.jsonl');
    const windows = list('windows-' + id + '.jsonl');
    assert.equal(left.length, 21);
    assert.equal(right.length, 21);
    assert.equal(offline.length, 10);
    for (const [n, inventory] of offline.entries()) {
      const [i, j, source] = primary[id * 10 + n];
      assert.deepEqual([i, j], [id, n]);
      const pair = (k) => ({ primary: evidence(left[k]), shadow: evidence(right[k]) });
      snapshots.push({
        id,
        n,
        source,
        structural: pair(n),
        worker: pair(n + 10),
        eligible: n === 0 ? pair(20) : undefined,
        inventory,
        window: windows.find((r) => r.n === n),
      });
    }
    assert.equal(windows.length, snapshots.filter((s) => s.id === id && s.window).length);
  }
  checks.httpPerReader = primary.length;
  checks.browserPerReader = pins.length * 3;
  fs.mkdirSync(dest, { mode: 0o700 });
  function save(name, lines) {
    fs.writeFileSync(dest + '/' + name, lines.map((x) => JSON.stringify(x) + '\n').join(''), {
      flag: 'wx',
      mode: 0o600,
    });
  }
  save('snapshots.jsonl', snapshots);
  save('checks.json', [checks]);
  if (publications) save('publications.jsonl', publications);
}
module.exports = { report, list, get };
if (require.main === module) {
  const checks = {};
  for (const name of ['provision', 'before', 'compare', 'separate', 'colocate', 'after'])
    checks[name] = get(name);
  checks.recovery = list('recovery.jsonl');
  checks.activation = list('activations.jsonl');

  report(checks);
}
