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
  // Account for every logical builder operation against the original writer.
  // The treatment changes only the private database and where reads occur.
  const physical = ['payloadBytes', 'reads', 'archiveBytes', 'stageBytes'];
  same(
    r,
    stage,
    work(stage).filter((k) => arm === 'control' || !physical.includes(k)),
  );
  same(row, reference, ['memberSlots', 'memberBlocks']);
  if (arm === 'candidate') {
    assert.deepEqual(row.replay, { payloadBytes: 0, loaded: 0, fetches: 0 });
    assert.equal(r.confirmed, stage.blocks);
    assert.equal(r.payloadBytes, 32 * r.confirmed);
    assert(r.archiveBytes > 0 && r.stageBytes > 0 && r.reads >= 0);
    const { capacity, resident, overflow, writes, sql, operations } = r.positions;
    for (const n of [capacity, resident, overflow, writes, sql, operations])
      assert(Number.isSafeInteger(n) && n >= 0);
    assert.equal(capacity, 1 << 19);
    assert(resident <= capacity && sql >= writes);
    assert.equal(resident + overflow, r.members);
    assert(operations > 0);
  }
  assert(r.ms > 0 && r.cpuMs > 0 && r.compileMs > 0 && r.composeMs > 0 && row.marks.replay >= r.ms);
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

function compareReplay(row, control) {
  if (row.kind !== 'checked') return;
  const r = row.metrics.replay,
    baseline = control.metrics.replay;
  assert(r.archiveBytes < baseline.archiveBytes);
  assert(r.stageBytes < baseline.stageBytes);
  assert(r.positions.sql < r.positions.operations);
  assert.equal(r.positions.overflow, 0);
  assert.equal(r.positions.writes, 0);
  assert(row.scratchBytes < control.scratchBytes);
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
  if (row.kind === 'checked') {
    same(row, prior, ['proof']);
    same(row.metrics.replay, prior.metrics.replay, work(prior.metrics.replay));
  }
}
function historyResult(candidates, controls) {
  const edits = (run, k) =>
    run
      .filter((r) => r.index && r.kind === 'checked')
      .reduce((n, r) => n + (k === 'replay' ? r.marks.replay : r[k]), 0);
  const wall =
    Math.max(...candidates.map((r) => edits(r, 'replay'))) <
    Math.min(...controls.map((r) => edits(r, 'replay')));
  const cpu = candidates.every((r, i) => edits(r, 'cpuMs') < edits(controls[i], 'cpuMs'));
  console.log('Both pairs match all four historical exports, independent bindings and cold proofs');
  for (const [i, candidate] of candidates.entries()) {
    for (const run of [controls[i], candidate]) {
      const seconds = (k) => (edits(run, k) / 1000).toFixed(2);
      console.log(
        'Pair',
        i + 1,
        run[0].verifier,
        'replay',
        seconds('replay'),
        's, verifier',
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

function diagnostic(trial, stage, controls, candidates) {
  const comparison = [];
  for (const name of ['old1', 'new1', 'new2', 'old2']) {
    const rows = trial(name);
    let ms = 0,
      cpuMs = 0;
    for (const [i, row] of rows.entries()) {
      const match = (name.startsWith('old') ? controls : candidates)[Number(name.at(-1)) - 1][i];
      same(row, stage[i], ['index', 'revision', 'root', 'indexRoot', 'reuse']);
      same(row, match, ['verifier']);
      assert((i ? row.setupMs === 0 : row.setupMs > 0) && row.prepareMs > 0 && row.peakKiB > 0);
      if (row.reuse) {
        assert.equal(match.kind, 'rebind');
        assert(!('work' in row || 'ms' in row || 'cpuMs' in row));
        continue;
      }
      const r = match.metrics.replay;
      same(row.work, r, work(r));
      assert(
        row.ms >= row.work.ms &&
          row.work.ms > 0 &&
          row.cpuMs >= row.work.cpuMs &&
          row.work.cpuMs > 0,
      );
      assert(row.reads > 0 && row.compressed > 0);
      if (i) {
        ms += row.ms;
        cpuMs += row.cpuMs;
      }
    }
    comparison.push({ ms, cpuMs });
    console.log(
      'Replay only',
      name,
      'edit wall',
      (ms / 1000).toFixed(2),
      's, Node CPU',
      (cpuMs / 1000).toFixed(2),
      's',
    );
  }
  const [a, b, c, d] = comparison;
  const ahead = (x, y) => x.ms < y.ms && x.cpuMs < y.cpuMs;
  console.log('Directional replay-only criterion', ahead(b, a) && ahead(c, d) ? 'met' : 'missed');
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
  const prior = ref('declaration-validation', history ? 'first' : 'small');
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
      checkSession(row, 'candidate', prior[i], w, stage[i]);
      if (row.proof?.inventory) assert.equal(row.proof.basis, run[i - 1].root);
      if (!history) continue;
      checkSession(control, 'control', prior[i], w, stage[i]);
      if (control.proof) same(control, prior[i], ['proof']);
      same(control, prior[i], [...selection, 'archive', 'replay', 'io']);
      compareReplay(row, control);
      if (pair) {
        repeat(row, candidates[0][i]);
        repeat(control, controls[0][i]);
      }
      if (row.proof?.inventory) {
        assert.notEqual(row.proof.commitment, control.proof.commitment);
        assert(row.memberSlots < w.proof.lanes.records.n);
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
  if (history) {
    historyResult(candidates, controls);
    diagnostic(trial, stage, controls, candidates);
  } else console.log('Ten generated revisions match native, cold and decoded wire proofs');
}
function pressure() {
  const stages = ['insert', 'read', 'drop', 'after drop', 'reinsert', 'after reinsert'];
  const readProbe = (name) =>
    fs
      .readFileSync(base + '/' + name + '.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
  const a = readProbe('pressure'),
    b = readProbe('overflow');
  assert.equal(a.length, 18);
  assert.equal(b.length, a.length);
  const regressions = [];
  for (const [i, old] of a.entries()) {
    const current = b[i],
      factor = [1, 2, 8][Math.floor(i / 6)],
      k = i % 6,
      n = 4096 * factor;
    same(current, old, ['factor', 'stage', 'reference', 'resident', 'overflow', 'writes']);
    assert.equal(old.factor, factor);
    assert.equal(old.stage, stages[k]);
    assert.equal(old.reference, [n, n, 32, n, n / 2, n][k]);
    const divisor = k === 2 || k === 3 ? 2 : 1;
    assert.equal(old.resident, 4096 / divisor);
    assert.equal(old.overflow, (n - 4096) / divisor);
    assert.equal(old.writes, k === 0 ? old.overflow : k === 4 ? old.overflow / 2 : 0);
    for (const row of [old, current]) {
      assert(Number.isSafeInteger(row.sql) && row.sql >= row.writes);
      assert.equal(row.regression, row.sql > row.reference);
    }
    if (old.regression) regressions.push([factor, old.stage]);
    assert(!current.regression && current.sql <= old.sql);
    if (k !== 0 && k !== 4) assert.equal(current.sql, old.sql);
  }
  assert.deepEqual(regressions, [
    [2, 'reinsert'],
    [8, 'insert'],
    [8, 'reinsert'],
  ]);
  console.log(
    'Reproduced three SQL count regressions. Follow-up stays within budget in all 18 stages.',
  );
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') {
  compare('generated');
  pressure();
}
if (mode !== 'generated') compare('history');
