'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [base = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
const digest = /^[a-f0-9]{64}$/;
function read(name, n, dir = base) {
  const rows = fs
    .readFileSync(dir + '/' + name + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(rows.length, n, name);
  for (const [i, row] of rows.entries()) assert.equal(row.index, i, name);
  return rows;
}
function same(row, prior, keys) {
  for (const key of keys) {
    assert(Object.hasOwn(row, key) && Object.hasOwn(prior, key), key);
    assert.deepEqual(row[key], prior[key], key + ' differs');
  }
}
function measured(row) {
  for (const name of ['ms', 'cpuMs', 'peakKiB', 'scratchBytes', 'reads'])
    assert(row[name] > 0, name);
  assert(row.acquisitionMs >= 0);
  assert.equal(row.calls.admissions + row.calls.drafts, 0);
}
const identity = ['index', 'revision', 'root', 'indexRoot', 'inputScope', 'binding'];

// Compare against pre-split item counts and the separately generated
// public representation. No timing criterion can waive an equality.
function verification(row, previous, wire, split) {
  measured(row);
  same(row, previous, [...identity, 'mode', 'kind', 'calls', 'reads']);
  same(row, wire, identity);
  assert(!('snapshotId' in row));
  if (row.kind === 'rebind') {
    same(row, previous, ['basis']);
    assert(!('proof' in row) && !('metrics' in row));
    assert(Object.values(row.calls).every((n) => n === 0));
    if (split) assert.deepEqual(row.sorts, { runs: 0, bytes: 0 });
    return;
  }
  assert.equal(row.kind, 'checked');
  const current = row.metrics,
    prior = previous.metrics;
  same(current, prior, ['body', 'validation', 'queries', 'indexes']);
  same(current.shapes, prior.shapes, ['local']);
  same(current.graph, prior.graph, [
    'subjects',
    'triples',
    'warm',
    'queries',
    'written',
    'retained',
  ]);
  for (const phase of [
    'record-schema',
    'identities-source-flow',
    'graph-provenance',
    'native-members',
    'assembly-schema',
    'verified-index',
    'ontology',
  ]) {
    assert(row.marks[phase] > 0, phase);
  }
  const v = current.validation,
    { facts, records } = row.proof.lanes;
  assert.equal(v.checkedRecords + v.reusedRecords, records.n);
  assert.equal(v.checkedSubjects + v.reusedSubjects, records.n);
  assert.equal(v.checkedFacts + v.reusedFacts, facts.n);
  assert(v.nonlocal > 0 && v.checkedSubjects >= v.nonlocal);
  if (!split) {
    same(row, wire, ['proof']);
    same(current, prior, ['sortedBytes']);
    assert(row.marks.publicId > 0);
    return;
  }
  assert(!('publicId' in row.marks) && !('sortedBytes' in current));
  assert(row.sorts.bytes > 0 && row.sorts.runs > 0);
  const { snapshotId, ordered, ...expected } = wire.proof;
  assert(snapshotId && ordered);
  assert.deepEqual(row.proof, {
    ...expected,
    privateOrder: wire.privateOrder,
    lanes: { ...expected.lanes, facts: wire.factWitness },
  });
}

function compare(profile) {
  const history = profile === 'history',
    n = history ? 4 : 10;
  const ref = (dir, name) => read(name, n, __dirname + '/../' + dir + '/results');
  const stage = read(profile, n),
    exports = read(profile + '-wire', n);
  const previous = ref('receipts', history ? 'first' : 'small');
  const cold = ref('admission', history ? 'cold' : 'base');
  const rows = read(history ? 'first' : 'small', n);
  const matched = history && read('matched', n),
    repeat = history && read('second', n);
  const pins = history && read('bindings', n);
  const baseline = history && read('prior-wire', n, __dirname + '/results');
  const analysis = history && ref('reuse', 'history-full');
  if (history) assert.deepEqual(pins, ref('admission', 'bindings'));
  for (const [i, wire] of exports.entries()) {
    measured(wire);
    same(wire, stage[i], ['index', 'revision', 'root', 'indexRoot']);
    same(wire, cold[i], [...identity, 'proof']);
    assert.equal(wire.decoded, !history);
    assert(
      wire.encoded > 0 &&
        wire.scratchBytes >= wire.encoded &&
        wire.sortParts > 0 &&
        wire.sortBytes > 0,
    );
    assert.match(wire.digest, digest);
    assert.equal(wire.digest, wire.readback);
    assert(wire.marks.readback > 0);
    assert.match(wire.privateOrder, digest);
    assert.match(wire.factWitness.witness, digest);
    assert.equal(wire.factWitness.n, wire.proof.lanes.facts.n);
    assert.deepEqual(
      wire.calls,
      Object.fromEntries(Object.keys(previous[i].calls).map((k) => [k, 0])),
    );
    verification(rows[i], previous[i], wire, true);
    if (!history) continue;
    verification(repeat[i], previous[i], wire, true);
    verification(matched[i], previous[i], wire, false);
    same(repeat[i], rows[i], ['sorts']);
    same(wire, pins[i], ['index', 'binding', 'revision']);
    same(wire.proof, pins[i], ['excerpts', 'retained', 'verified']);
    same(wire, analysis[i], ['index', 'revision', 'inputScope']);
    same(wire.proof, analysis[i], ['assembly', 'ordered', 'lanes', 'snapshotId']);
    same(wire, baseline[i], ['encoded', 'digest']);
    same(wire.proof, baseline[i], ['assembly', 'ordered']);
    assert.equal(wire.proof.snapshotId, baseline[i].legacy);
    if (rows[i].kind === 'rebind') {
      const prior = exports[i - 1];
      assert.equal(rows[i].basis, prior.revision);
      same(wire, prior, ['root', 'indexRoot']);
      for (const field of ['digest', 'inputScope', 'binding', 'privateOrder'])
        assert.notEqual(wire[field], prior[field]);
      for (const field of ['assembly', 'snapshotId', 'ordered', 'excerpts'])
        assert.notEqual(wire.proof[field], prior.proof[field]);
    }
  }
  if (history) {
    const edits = (run) =>
      run.filter((r, i) => i > 0 && r.kind === 'checked').reduce((n, r) => n + r.ms, 0);
    const ok = [rows, repeat].every((run) => edits(run) < edits(matched));
    console.log(
      'Both native passes and the matched verifier agree with all four full analyses, independent bindings and wire digests',
    );
    console.log('Local timing criterion ' + (ok ? 'met' : 'missed'));
  } else console.log('Ten generated revisions match native, cold and decoded wire proofs');
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') compare('generated');
if (mode !== 'generated') compare('history');
