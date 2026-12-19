'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [base = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
const ref = __dirname + '/../admission/results';
const read = (key, n, dir = base) => {
  const rows = fs
    .readFileSync(dir + '/' + key + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(rows.length, n, key);
  for (const [i, row] of rows.entries()) assert.equal(row.index, i, key);
  return rows;
};
function same(a, b, fields) {
  for (const k of fields) {
    assert(Object.hasOwn(a, k) && Object.hasOwn(b, k), k);
    assert.deepEqual(a[k], b[k], k + ' differs');
  }
}

function reconcile(row, expected, cold, stage) {
  same(row, stage, ['index', 'revision', 'root', 'indexRoot']);
  same(row, expected, [
    'index',
    'revision',
    'inputScope',
    'binding',
    'root',
    'indexRoot',
    'kind',
    'calls',
    'reads',
    'mode',
  ]);
  assert(row.ms > 0 && row.cpuMs > 0 && row.scratchBytes > 0 && row.peakKiB > 0 && row.reads > 0);
  assert.equal(row.calls.drafts + row.calls.admissions, 0);
  if (row.kind === 'rebind') {
    same(row, expected, ['basis']);
    assert(!Object.hasOwn(row, 'metrics') && !Object.hasOwn(row, 'proof'));
    assert(Object.values(row.calls).every((n) => n === 0));
    return;
  }
  assert.equal(row.kind, 'checked');
  assert.equal(row.calls.jena, 1);
  same(row, cold, ['proof']);
  same(row, expected, ['proof']);
  const current = row.metrics,
    old = expected.metrics;
  same(current, old, ['body', 'queries', 'indexes', 'sortedBytes']);
  same(current.shapes, old.shapes, ['local']);
  same(current.graph, old.graph, ['subjects', 'triples', 'warm', 'queries', 'written', 'retained']);
  assert(row.marks['graph-provenance'] > 0 && row.marks.publicId > 0 && row.marks.ontology > 0);
}

function receipts(row, disabled) {
  const v = row.metrics.validation,
    { facts, records } = row.proof.lanes;
  for (const n of Object.values(v)) assert(Number.isSafeInteger(n) && n >= 0);
  assert.equal(v.checkedRecords + v.reusedRecords, records.n);
  assert.equal(v.checkedSubjects + v.reusedSubjects, records.n);
  assert.equal(v.checkedFacts + v.reusedFacts, facts.n);
  assert(v.checkedSubjects >= v.nonlocal && v.nonlocal > 0);
  assert(v.reusedSubjects <= v.reusedRecords && v.reusedSubjects <= v.reusedFacts);
  assert(v.checkedFacts > 0 && v.checkedRecords > 0 && row.marks['record-schema'] > 0);
  assert(v.entries <= 262144);
  if (disabled) assert.equal(v.entries, 0);
  else assert(v.entries > 0);
  if (disabled || row.index === 0) {
    assert.equal(v.reusedRecords + v.reusedSubjects + v.reusedFacts + v.bindings, 0);
  } else {
    assert(v.reusedRecords > 0 && v.reusedFacts > 0 && v.reusedSubjects > 0);
    assert(v.bindings >= v.reusedRecords);
  }
}
function compare(generated) {
  const n = generated ? 10 : 4;
  const stage = read(generated ? 'generated' : 'history', n);
  const first = read(generated ? 'small' : 'first', n);
  const control = read(generated ? 'base' : 'matched', n);
  const previous = read(generated ? 'small' : 'first', n, ref);
  const cold = read(generated ? 'base' : 'cold', n, ref);
  const second = generated ? null : read('second', n);
  if (!generated) assert.deepEqual(read('bindings', n), read('bindings', n, ref));
  for (let i = 0; i < n; i++) {
    for (const r of [first[i], control[i], ...(second ? [second[i]] : [])]) {
      reconcile(r, previous[i], cold[i], stage[i]);
      if (r.kind === 'rebind') {
        assert(!generated && i === n - 1);
        same(r, stage[i - 1], ['root', 'indexRoot']);
        assert.notEqual(r.binding, previous[i - 1].binding);
        assert.notEqual(cold[i].proof.snapshotId, cold[i - 1].proof.snapshotId);
        assert.notEqual(cold[i].proof.assembly, cold[i - 1].proof.assembly);
        continue;
      }
      if (!generated && r === control[i]) assert(!Object.hasOwn(r.metrics, 'validation'));
      else receipts(r, r === control[i]);
    }
    if (second && first[i].metrics) same(first[i].metrics, second[i].metrics, ['validation']);
    if (generated)
      assert.equal(first[i].metrics.validation.nonlocal, control[i].metrics.validation.nonlocal);
  }
  console.log(
    generated
      ? 'Ten generated revisions match with and without receipts, including ordered cold proofs'
      : 'Both runs and the matched control agree with all four historical bindings, checked inventories and cold exports',
  );
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') compare(true);
if (mode !== 'generated') compare(false);
