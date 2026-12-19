'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [base = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
function read(file, n, folder = base) {
  const rows = fs
    .readFileSync(folder + '/' + file + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(rows.length, n, file);
  for (const [i, row] of rows.entries()) assert.equal(row.index, i, file);
  return rows;
}
const reference = (file, n = 4, trial = 'assembly') =>
  read(file, n, __dirname + '/../' + trial + '/results');
function same(a, b, fields) {
  for (const field of fields) {
    assert(Object.hasOwn(a, field) && Object.hasOwn(b, field), field);
    assert.deepEqual(a[field], b[field], field + ' differs');
  }
}
function check(row, stage, ref, cold, history) {
  const { index: i } = row;
  const hit = history && !cold && i === 3;
  same(row, stage, ['index', 'revision', 'root', 'indexRoot']);
  same(row, ref, ['index', 'revision', 'root', 'indexRoot', 'inputScope']);
  assert(row.peakKiB > 0 && row.ms > 0 && row.cpuMs > 0 && row.reads > 0 && row.scratchBytes > 0);
  assert.equal(row.mode, cold ? 'cold' : 'incremental');
  assert.match(row.binding, /^[0-9a-f]{64}$/);
  assert.equal(row.kind, hit ? 'rebind' : 'checked');
  assert.equal(row.calls.drafts, 0);
  assert.equal(row.calls.admissions, 0);
  if (hit) {
    assert(Object.values(row.calls).every((n) => n === 0));
    assert(!Object.hasOwn(row, 'proof') && !Object.hasOwn(row, 'metrics'));
    return;
  }
  assert.equal(row.calls.jena, 1);
  assert.equal(row.calls.analyses, 1);
  same(row.proof, ref, ['assembly', 'snapshotId', 'ordered', 'lanes']);
  assert.equal(row.proof.verified, ref.spans.n);
  assert.equal(row.proof.retained, ref.kept.n);
  assert.match(row.proof.excerpts, /^[0-9a-f]{64}$/);
  const { body, graph, queries, shapes, indexes, sortedBytes } = row.metrics;
  const { postings } = indexes;
  assert.equal(row.calls.bodies, body.built);
  assert(
    sortedBytes > 0 &&
      row.marks.publicId > 0 &&
      row.marks.ontology > 0 &&
      row.marks['verified-index'] > 0,
  );
  assert(queries.executed + queries.reused > 0 && shapes.local.globalShapes > 0);
  assert.equal(graph.subjects, ref.lanes.records.n);
  assert.equal(graph.queries, queries.executed);
  if (cold || !i) {
    assert(!graph.warm && graph.written === graph.triples);
    for (const n of [queries.reused, shapes.local.reused, body.reused, graph.retained])
      assert.equal(n, 0);
    assert.equal(postings.records, ref.lanes.records.n);
    assert.equal(postings.relations, ref.lanes.associations.n);
    assert.equal(postings.coverage, ref.lanes.coverage.n);
    assert.equal(indexes.members, ref.lanes.records.n);
    assert.equal(indexes.edgeFiles, indexes.files);
  } else {
    assert(graph.warm && shapes.local.reused > 0);
    assert.deepEqual(postings, stage.postings);
    if (history) {
      assert(
        body.reused > 0 && indexes.members < graph.subjects && postings.records < graph.subjects,
      );
      assert(indexes.emitters < indexes.files && indexes.edgeFiles < indexes.files);
    }
  }
}

function compare(rows, control, staged, ref, previous, bindings) {
  const history = !!bindings;
  for (const [i, row] of rows.entries()) {
    const cold = control[i],
      expected = ref[i];
    check(cold, staged[i], expected, true, history);
    check(row, staged[i], expected, false, history);
    same(row, cold, ['binding', 'revision', 'inputScope', 'indexRoot', 'root']);
    if (history) {
      same(row, bindings[i], ['index', 'binding', 'revision']);
      same(cold.proof, bindings[i], ['excerpts', 'verified', 'retained']);
    }
    if (row.kind === 'rebind') {
      assert.equal(row.basis, rows[i - 1].revision);
      same(row, rows[i - 1], ['root', 'indexRoot']);
      for (const field of ['binding', 'inputScope', 'revision'])
        assert.notEqual(row[field], rows[i - 1][field]);
      assert.notEqual(cold.proof.snapshotId, control[i - 1].proof.snapshotId);
      assert.notEqual(cold.proof.assembly, control[i - 1].proof.assembly);
      continue;
    }
    same(cold, row, ['proof']);
    const { body, queries, shapes, graph } = row.metrics;
    const c = cold.metrics,
      prior = previous[i].metrics;
    assert.equal(c.body.built, body.built + body.reused);
    assert.deepEqual(body, prior.body);
    assert.equal(c.queries.executed, queries.executed + queries.reused);
    assert.equal(queries.roster, c.queries.roster);
    same(queries, prior.queries, ['executed', 'reused']);
    assert.equal(c.shapes.local.evaluated, shapes.local.reused + shapes.local.evaluated);
    assert.equal(c.shapes.local.globalShapes, shapes.local.globalShapes);
    assert.deepEqual(prior.shapes.local, shapes.local);
    same(graph, c.graph, ['subjects', 'triples']);
    same(graph, prior.graph, ['subjects', 'triples', 'written', 'retained']);
  }
}
function generated() {
  const rows = read('small', 10);
  compare(
    rows,
    read('base', 10),
    read('generated', 10),
    reference('edits', 10),
    reference('controls', 10),
  );
  assert.equal(rows[8].metrics.body.invalidated, 1);
  assert(rows[7].metrics.indexes.files < rows[6].metrics.indexes.files);
  console.log('Ten generated revisions match cold, admitted and exported results');
}
function history() {
  const stages = read('history', 4),
    bindings = read('bindings', 4),
    cold = read('cold', 4);
  const audit = reference('audit'),
    full = reference('history-full', 4, 'reuse');
  const previous = reference('first', 4, 'dependencies');
  const first = read('first', 4),
    second = read('second', 4);
  for (const rows of [first, second]) compare(rows, cold, stages, audit, previous, bindings);
  for (const [i, row] of first.entries()) {
    same(full[i], audit[i], [
      'revision',
      'assembly',
      'snapshotId',
      'ordered',
      'inputScope',
      'lanes',
      'spans',
      'kept',
    ]);
    same(row, second[i], ['index', 'kind', 'binding', 'revision', 'calls']);
    if (row.metrics) {
      same(row, second[i], ['proof']);
      same(row.metrics, second[i].metrics, ['indexes', 'body', 'queries', 'sortedBytes']);
      same(row.metrics.shapes, second[i].metrics.shapes, ['local']);
    }
  }
  console.log(
    'Four historical revisions match independent full analysis, native bindings and cold checks in both runs',
  );
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') generated();
if (mode !== 'generated') history();
