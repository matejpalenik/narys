'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [base = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
const digest = /^[a-f0-9]{64}$/;
const identity = ['index', 'revision', 'root', 'indexRoot', 'inputScope', 'binding'];
const selection = ['memberSlots', 'memberBlocks', 'reads'];
const bytes = ['payloadBytes', 'loaded', 'fetches'];
const wireFields = [
  ...identity,
  'proof',
  'encoded',
  'digest',
  'readback',
  'privateOrder',
  'factWitness',
];
function read(dir, name, n) {
  const rows = fs
    .readFileSync(dir + '/' + name + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(rows.length, n, name);
  for (const [i, row] of rows.entries()) assert.equal(row.index, i, name);
  return rows;
}
function same(row, prior, fields) {
  for (const k of fields) {
    assert(Object.hasOwn(row, k) && Object.hasOwn(prior, k), k);
    assert.deepEqual(row[k], prior[k], k + ' differs');
  }
}
function measured(row) {
  for (const name of ['ms', 'cpuMs', 'peakKiB', 'scratchBytes', 'reads'])
    assert(Number.isFinite(row[name]) && row[name] > 0, name);
  assert(row.acquisitionMs >= 0);
  assert.equal(row.calls.admissions + row.calls.drafts, 0);
}
function work(stage) {
  return Object.keys(stage).filter((k) => k !== 'ms' && k !== 'peakKiB' && !k.endsWith('Ms'));
}

function compareWire(row, prior, cold, stage, generated) {
  measured(row);
  same(row, prior, wireFields);
  same(row, cold, [...identity, 'proof']);
  same(row, stage, ['index', 'revision', 'root', 'indexRoot']);
  assert.equal(row.decoded, generated);
  assert(
    row.encoded > 0 && row.scratchBytes >= row.encoded && row.sortParts > 0 && row.sortBytes > 0,
  );
  assert.equal(row.digest, row.readback);
  assert.match(row.digest, digest);
  assert(row.marks.readback > 0);
  assert.equal(row.factWitness.n, row.proof.lanes.facts.n);
  assert(Object.values(row.calls).every((n) => n === 0));
  same(row, prior, ['calls']);
}

// Check the observed work against pinned controls, never just against a
// second run of the same experiment. Omit only the release-specific seal
// when the checker implementation or generated trust directory differs.
function checkSession(row, arm, reference, wire, stage) {
  measured(row);
  assert.equal(row.verifier, arm);
  same(row, reference, [...identity, 'kind', 'mode', 'calls', 'sorts']);
  same(row, wire, identity);
  assert(!('snapshotId' in row) && !('publicId' in row.marks));
  for (const k of bytes) {
    for (const store of [row.archive, row.replay])
      assert(Number.isSafeInteger(store[k]) && store[k] >= 0);
    assert.equal(row.io[k], row.archive[k] + row.replay[k], k);
  }
  assert(row.io.loaded >= row.memberSlots && row.io.fetches >= row.memberBlocks);
  assert(row.archive.fetches <= row.reads);
  if (row.kind === 'rebind') {
    same(row, reference, ['basis', 'reads']);
    assert(!row.metrics && !row.proof);
    assert.equal(
      row.memberSlots + row.memberBlocks + row.io.payloadBytes + row.io.loaded + row.io.fetches,
      0,
    );
    assert(Object.values(row.calls).every((n) => n === 0));
    return;
  }
  assert.equal(row.kind, 'checked');
  assert.equal(row.calls.jena, 1);
  assert(row.memberSlots > 0 && row.memberBlocks > 0 && row.io.payloadBytes > 0);
  for (const mark of [
    'replay',
    'partition',
    'record-schema',
    'identities-source-flow',
    'graph-provenance',
    'ontology',
  ])
    assert(row.marks[mark] > 0, mark);
  const { metrics, proof } = row;
  const { partition: p, validation: v, graph: g, queries: q, replay: r } = metrics;
  const { records, coverage, associations, facts } = wire.proof.lanes;
  same(r, stage, work(stage));
  same(metrics, reference.metrics, ['partition', 'queries', 'validation']);
  if (row.index) same(metrics, reference.metrics, ['coverage']);
  else same(metrics, reference.metrics, ['body', 'indexes']);
  same(metrics.shapes, reference.metrics.shapes, ['local']);
  same(g, reference.metrics.graph, work(reference.metrics.graph));
  assert.equal(q.reused, 0);
  assert.equal(g.warm, false);
  assert.equal(g.subjects, p.visited);
  assert.equal(p.visited + p.omitted, records.n);
  assert.equal(p.changed + p.indirect + p.reused, p.owners);
  assert.equal(p.owners, r.files);
  assert.equal(r.members, records.n);
  assert.equal(r.relations, associations.n);
  assert.equal(r.assessments, coverage.n);
  assert.equal(v.checkedRecords + v.reusedRecords, p.visited);
  assert.equal(v.checkedSubjects + v.reusedSubjects, p.visited);
  assert.equal(v.checkedFacts + v.reusedFacts + p.inherited, facts.n);
  assert(!('snapshotId' in proof));
  if (!row.index) {
    same(row, reference, ['proof']);
    assert.equal(p.full, 'initial');
    assert.equal(p.visited, records.n);
    assert.equal(row.calls.analyses, 1);
    assert(row.sorts.runs > 0);
    return;
  }
  assert.equal(p.full, null);
  assert.equal(row.calls.analyses, 0);
  assert.deepEqual(row.sorts, { runs: 0, bytes: 0 });
  assert(row.marks.slice > 0 && row.marks.account > 0);
  assert(!('assembly' in proof) && !('lanes' in proof) && !('privateOrder' in proof));
  same(proof, reference.proof, ['basis', 'current', 'inventory', 'checkedSpans']);
  assert.match(proof.commitment, digest);
  assert.equal(proof.current.n + p.inherited, facts.n);
  assert.equal(metrics.coverage + p.hiddenCoverage, coverage.n);
  assert.deepEqual(proof.inventory, {
    records: records.n,
    associations: associations.n,
    coverage: coverage.n,
    facts: facts.n,
    verified: wire.proof.verified,
    retained: wire.proof.retained,
  });
}

function declarations(row, control) {
  if (row.kind !== 'checked' || !row.index) return;
  const p = row.metrics.partition,
    prior = control.metrics.partition;
  same(p, prior, [
    'classified',
    'owners',
    'dependencies',
    'changed',
    'indirect',
    'reused',
    'inheritedRoots',
  ]);
  assert.equal(p.visited + p.declarations - p.checked, prior.visited);
  assert.equal(p.headerFacts + prior.inherited, p.inherited);
  assert.equal(p.hiddenAssessments + prior.hiddenCoverage, p.hiddenCoverage);
  assert(
    p.modules > 0 &&
      p.modules <= p.owners &&
      p.headers >= p.changed + p.indirect &&
      p.headers < p.owners,
  );
  assert(p.endpoints <= p.checked && p.checked < p.declarations);
  assert(p.headerFacts > 0 && p.ownersSkipped > 0 && p.hiddenRelations > 0);
  assert.equal(row.proof.basis, control.proof.basis);
  assert.deepEqual(row.proof.inventory, control.proof.inventory);
}
function repeat(row, prior) {
  same(row, prior, [
    ...identity,
    ...selection,
    'kind',
    'verifier',
    'calls',
    'sorts',
    'archive',
    'replay',
    'io',
  ]);
  if (row.kind === 'checked') same(row, prior, ['proof']);
}
function historyResult(candidates, controls) {
  const edits = (run, k) =>
    run.filter((r) => r.index && r.kind === 'checked').reduce((n, r) => n + r[k], 0);
  const wall =
    Math.max(...candidates.map((r) => edits(r, 'ms'))) <
    Math.min(...controls.map((r) => edits(r, 'ms')));
  const cpu = candidates.every((r, i) => edits(r, 'cpuMs') < edits(controls[i], 'cpuMs'));
  console.log('Both pairs match all four historical exports, independent bindings and cold proofs');
  for (const [i, candidate] of candidates.entries()) {
    for (const run of [controls[i], candidate]) {
      const seconds = (k) => (edits(run, k) / 1000).toFixed(2);
      console.log(
        'Pair',
        i + 1,
        run[0].verifier,
        'edits',
        seconds('ms'),
        's, Node CPU',
        seconds('cpuMs'),
        's, archive reads',
        edits(run, 'reads'),
      );
    }
  }
  console.log(
    'Local timing criterion ' +
      (wall && cpu ? 'met' : 'missed') +
      ' (wall ' +
      wall +
      ', Node CPU ' +
      cpu +
      ')',
  );
}

function compare(profile) {
  const history = profile === 'history',
    n = history ? 4 : 10;
  const trial = (name) => read(base, name, n);
  const ref = (dir, name) => read(__dirname + '/../' + dir + '/results', name, n);
  const stage = trial(profile),
    writer = ref('graph-delta', profile);
  const wire = trial(profile + '-wire'),
    priorWire = ref('graph-delta', profile + '-wire');
  const cold = ref('admission', history ? 'cold' : 'base');
  const prior = ref('graph-delta', history ? 'first' : 'small');
  const witness = ref('declarations', history ? 'compare-mixed' : 'small');
  const candidates = history ? [trial('first'), trial('second')] : [trial('small')];
  const controls = history ? [trial('control1'), trial('control2')] : [prior];
  const pins = history && trial('bindings');
  const baseline = history && ref('export-split', 'prior-wire');
  const original = history && ref('reuse', 'history-full');
  if (history) assert.deepEqual(pins, ref('admission', 'bindings'));
  for (const [i, w] of wire.entries()) {
    same(stage[i], writer[i], work(writer[i]));
    compareWire(w, priorWire[i], cold[i], stage[i], !history);
    for (const [pair, run] of candidates.entries()) {
      const row = run[i],
        control = controls[pair][i];
      checkSession(row, 'candidate', witness[i], w, stage[i]);
      declarations(row, control);
      if (row.proof?.inventory) assert.equal(row.proof.basis, run[i - 1].root);
      if (!history) continue;
      checkSession(control, 'control', prior[i], w, stage[i]);
      if (control.proof) same(control, prior[i], ['proof']);
      same(control, prior[i], selection);
      same(row, witness[i], selection);
      same(row.io, witness[i].io, bytes);
      // The independent writer sees the same problem in both arms. Changes
      // in fetches must be attributable to selection in the input archive.
      same(row, control, ['replay']);
      if (pair) {
        repeat(row, candidates[0][i]);
        repeat(control, controls[0][i]);
      }
      if (row.proof?.inventory) {
        assert.notEqual(row.proof.commitment, witness[i].proof.commitment);
        assert(row.reads < control.reads && row.io.payloadBytes < control.io.payloadBytes);
        assert(row.memberSlots < control.memberSlots && row.memberSlots < w.proof.lanes.records.n);
        assert(row.metrics.partition.endpoints > 0);
      }
    }
    if (!history) continue;
    same(w, pins[i], ['index', 'binding', 'revision']);
    same(w.proof, pins[i], ['excerpts', 'retained', 'verified']);
    same(w, original[i], ['index', 'revision', 'inputScope']);
    same(w.proof, original[i], ['assembly', 'ordered', 'lanes', 'snapshotId']);
    same(w, baseline[i], ['encoded', 'digest']);
    assert.equal(w.proof.snapshotId, baseline[i].legacy);
    if (stage[i].reuse) {
      const last = wire[i - 1];
      assert.equal(candidates[0][i].basis, last.revision);
      same(w, last, ['root', 'indexRoot']);
      for (const field of ['digest', 'inputScope', 'binding', 'privateOrder'])
        assert.notEqual(w[field], last[field]);
      for (const field of ['assembly', 'snapshotId', 'ordered', 'excerpts'])
        assert.notEqual(w.proof[field], last.proof[field]);
    }
  }
  if (history) historyResult(candidates, controls);
  else console.log('Ten generated revisions match native, cold and decoded wire proofs');
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') compare('generated');
if (mode !== 'generated') compare('history');
