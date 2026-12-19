'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [folder = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
const lines = (f) =>
  fs
    .readFileSync(f + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const read = (name) => lines(folder + '/' + name);
const baseline = (name) => lines(__dirname + '/../reuse/results/' + name);
const calls = ['analyses', 'bodies', 'drafts', 'admissions', 'schemas', 'evidence', 'jena'];
function counts(row, n) {
  for (const name of calls) {
    assert.equal(row.calls[name], n === null ? 0 : name === 'bodies' ? n : 1, name);
  }
  assert(row.ms > 0);
}
function checked(row, initial) {
  const { body, schema, queries, graph, shapes, ranges, assembly } = row.metrics;
  counts(row, body.built);
  assert(body.built >= 0 && body.reused >= 0);
  assert.equal(queries.executed, graph.queries);
  assert(queries.executed + queries.reused > 0);
  assert(shapes.local.globalShapes > 0 && shapes.local.evaluated + shapes.local.reused > 0);
  assert.equal(graph.warm, !initial);
  assert.equal(ranges.checked + ranges.reused, ranges.total);
  assert(ranges.checked >= 0 && ranges.reused >= 0);
  if (initial) {
    for (const n of [
      body.reused,
      schema.reusedTerms,
      graph.retained,
      queries.reused,
      shapes.local.reused,
      ranges.reused,
      assembly.reusedRecords,
    ])
      assert.equal(n, 0);
    assert.equal(graph.triples, graph.written);
  } else {
    assert(body.reused > 0 && schema.reusedTerms > 0 && graph.retained > 0);
    assert(shapes.local.reused > 0 && ranges.reused > 0 && assembly.reusedRecords > 0);
  }
}
function compare(profile) {
  const full = baseline(profile + '-full'),
    old = baseline(profile + '-trial');
  const generated = profile === 'check';
  const names = generated ? ['small'] : ['first', 'second'];
  const pins = generated ? [0, 1, 2] : [0, 1, 2, 3];
  const audit = read(generated ? 'small-audit' : 'audit');
  for (const group of [full, old, audit])
    assert.deepEqual(
      group.map((r) => r.index),
      pins,
    );
  for (const i of pins) {
    const c = full[i],
      r = audit[i];
    for (const field of [
      'revision',
      'snapshotId',
      'assembly',
      'inputScope',
      'ordered',
      'lanes',
      'spans',
      'kept',
    ]) {
      assert.deepEqual(r[field], c[field], field + ' ' + i);
    }
    counts(r, null);
    assert.equal(r.elapsed.length, 21);
    assert(r.elapsed.every((ms) => ms > 0));
    assert(r.sortBytes > 0 && r.blockReads > 0);
  }
  let first;
  for (const name of names) {
    const rows = read(name);
    assert.deepEqual(
      rows.map((r) => r.index),
      pins,
    );
    for (const i of pins) {
      const c = full[i],
        r = rows[i],
        u = old[i];
      assert.equal(r.revision, c.revision);
      assert.equal(r.kind, u.kind);
      assert.deepEqual(r.witness, u.witness);
      assert.equal(r.receiptBytes, u.receiptBytes);
      if (u.kind === 'rebind') {
        assert.equal(r.metrics, undefined);
        counts(r, null);
        continue;
      }
      checked(r, i === 0);
      if (first) {
        const a = first[i].metrics,
          b = r.metrics;
        for (const field of ['body', 'assembly', 'schema', 'integrity', 'queries']) {
          assert.deepEqual(b[field], a[field], field + ' differs between repetitions');
        }
        assert.deepEqual(b.shapes.local, a.shapes.local);
        for (const field of ['subjects', 'triples', 'retained', 'written'])
          assert.equal(b.graph[field], a.graph[field]);
        for (const field of ['checked', 'reused', 'total', 'visited', 'removed'])
          assert.equal(b.ranges[field], a.ranges[field]);
      }
      const { assembly, body, schema, ranges, graph, shapes, queries } = r.metrics;
      assert.equal(assembly.id, c.assembly);
      assert.equal(body.built + body.reused, c.calls.bodies / c.calls.analyses);
      assert.equal(ranges.total, c.kept.n);
      assert.equal(graph.subjects, c.lanes.records.n);
      assert.equal(
        schema.reusedTerms + schema.checkedTerms + schema.repeatedTerms,
        c.lanes.facts.n,
      );
      assert.equal(shapes.local.globalShapes, rows[0].metrics.shapes.local.globalShapes);
      assert.equal(queries.executed + queries.reused, rows[0].metrics.queries.executed);
    }
    first ??= rows;
    console.log(
      name + ' passed',
      JSON.stringify({
        bodies: rows.map((r) => r.calls.bodies),
        ms: rows.map((r) => Math.round(r.ms)),
      }),
    );
  }
}
function edits() {
  const rows = read('generated');
  assert.deepEqual(
    rows.map((r) => r.name),
    [
      'initial',
      'local',
      'signature',
      'shared',
      'implementation',
      'resolution',
      'rename',
      'delete',
      'ambient',
      'comment',
    ],
  );
  for (const [i, row] of rows.entries()) {
    assert.equal(row.index, i);
    checked(row, !i);
    assert.equal(row.kept, row.metrics.ranges.total);
    assert(row.controlMs > 0);
    assert.equal(row.port, i < 5 ? 6 : 0);
    assert.equal(row.other, i === 5 ? 6 : 0);
    assert.equal(row.provider, i >= 4 && i < 7 ? 1 : 0);
  }
  assert.equal(rows[1].calls.bodies, 1);
  assert.equal(rows[5].calls.bodies, 0);
  assert.equal(rows[8].metrics.body.invalidated, 1);
  assert(rows[7].metrics.ranges.removed > 0);
  assert(rows[9].calls.bodies > 0);
  assert.equal(new Set(rows.map((r) => r.primary)).size, rows.length);
  assert.equal(new Set(rows.map((r) => r.ordered)).size, rows.length);
  console.log('Ten generated comparisons passed');
}
assert(['all', 'check', 'history', 'generated'].includes(mode));
if (mode === 'all' || mode === 'check') compare('check');
if (mode === 'all' || mode === 'generated') edits();
if (mode === 'all' || mode === 'history') compare('history');
