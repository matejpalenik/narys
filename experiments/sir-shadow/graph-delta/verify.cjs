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

function verification(row, previous, wire, stage, basis, history) {
  measured(row);
  same(row, previous, [...identity, 'mode', 'kind']);
  same(row, wire, identity);
  assert(!('snapshotId' in row));
  if (row.kind === 'rebind') {
    same(row, previous, ['basis', 'calls', 'reads']);
    assert(!row.metrics && !row.proof);
    assert.deepEqual(row.sorts, { runs: 0, bytes: 0 });
    assert.equal(row.memberSlots, 0);
    return;
  }
  assert.equal(row.kind, 'checked');
  assert(!('publicId' in row.marks));
  assert(!('snapshotId' in row.proof));
  const { metrics, proof } = row;
  const { partition: p, validation: v, replay: r } = metrics;
  const { records, associations, coverage, facts } = wire.proof.lanes;
  const count = records.n;
  assert.equal(metrics.graph.subjects, p.visited);
  assert.equal(metrics.graph.warm, false);
  assert.equal(metrics.queries.reused, 0);
  assert.equal(metrics.queries.roster, previous.metrics.queries.roster);
  assert.equal(
    metrics.queries.executed,
    previous.metrics.queries.executed + previous.metrics.queries.reused,
  );
  assert.equal(row.calls.jena, 1);
  assert.equal(r.members, count);
  assert.equal(r.relations, associations.n);
  assert.equal(r.assessments, coverage.n);
  assert.equal(r.retained, wire.proof.retained);
  same(r, stage, [
    'root',
    'indexRoot',
    'programs',
    'visited',
    'built',
    'skipped',
    'rebound',
    'emitted',
    'encoded',
    'verified',
    'retained',
    'postings',
    'blocks',
    'contributions',
    'edgeFiles',
  ]);
  assert(v.nonlocal > 0 && v.nonlocal <= v.checkedSubjects);
  assert.equal(v.checkedRecords + v.reusedRecords, p.visited);
  assert.equal(v.checkedSubjects + v.reusedSubjects, p.visited);
  assert.equal(p.visited + p.omitted, count);
  assert.equal(p.changed + p.indirect + p.reused, p.owners);
  assert.equal(p.owners, r.files);
  assert.equal(v.checkedFacts + v.reusedFacts + p.inherited, facts.n);
  assert(row.memberSlots > 0 && row.memberBlocks > 0);
  for (const name of [
    'replay',
    'partition',
    'record-schema',
    'identities-source-flow',
    'graph-provenance',
    'ontology',
  ])
    assert(row.marks[name] > 0, name);
  if (!basis) {
    assert.equal(p.full, 'initial');
    assert.equal(row.calls.analyses, 1);
    assert(row.sorts.runs > 0);
    same(row, previous, ['proof']);
    assert.equal(p.visited, count);
    assert.equal(p.inherited, 0);
    return;
  }
  assert.equal(p.full, null);
  assert(p.omitted > 0 && p.inherited > 0 && p.inheritedRoots > 0);
  assert.equal(proof.basis, basis.root);
  assert.match(proof.commitment, digest);
  assert.match(proof.current.witness, digest);
  assert.equal(proof.current.n + p.inherited, facts.n);
  assert.deepEqual(proof.inventory, {
    records: count,
    associations: associations.n,
    coverage: coverage.n,
    facts: facts.n,
    verified: wire.proof.verified,
    retained: wire.proof.retained,
  });
  assert.equal(metrics.coverage + p.hiddenCoverage, coverage.n);
  assert.equal(row.calls.analyses, 0);
  assert(!('assembly' in proof) && !('snapshotId' in proof) && !('lanes' in proof));
  assert.deepEqual(row.sorts, { runs: 0, bytes: 0 });
  assert(row.marks.slice > 0 && row.marks.account > 0);
  if (history) {
    // Include actual compact blocks fetched from both stores, not just
    // the number of records handed to the validator.
    for (const n of [p.visited, p.classified, r.encoded, r.postings.records, row.memberSlots])
      assert(n < count);
    assert(p.excerpts < r.retained && proof.checkedSpans < wire.proof.verified);
  }
}
function compare(profile) {
  const history = profile === 'history',
    n = history ? 4 : 10;
  const ref = (dir, name) => read(name, n, __dirname + '/../' + dir + '/results');
  const stage = read(profile, n),
    exports = read(profile + '-wire', n);
  const previous = ref('export-split', history ? 'first' : 'small');
  const cold = ref('admission', history ? 'cold' : 'base');
  const rows = read(history ? 'first' : 'small', n);
  const repeated = history && read('repeated', n);
  const matched = history && read('matched', n),
    repeat = history && read('second', n);
  const pins = history && read('bindings', n);
  const baseline = history && ref('export-split', 'prior-wire');
  const exported = ref('export-split', profile + '-wire');
  const analysis = history && ref('reuse', 'history-full');
  if (history) assert.deepEqual(pins, ref('admission', 'bindings'));
  for (const [i, wire] of exports.entries()) {
    measured(wire);
    same(wire, exported[i], [
      ...identity,
      'proof',
      'digest',
      'readback',
      'encoded',
      'privateOrder',
      'factWitness',
    ]);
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
    verification(rows[i], previous[i], wire, stage[i], rows[i - 1], history);
    if (!history) continue;
    verification(repeat[i], previous[i], wire, stage[i], repeat[i - 1], history);
    measured(matched[i]);
    measured(repeated[i]);
    same(repeated[i], matched[i], [...identity, 'mode', 'kind', 'calls', 'sorts', 'reads']);
    same(matched[i], previous[i], [...identity, 'kind', 'mode', 'calls']);
    if (rows[i].kind === 'checked') {
      same(matched[i], previous[i], ['proof']);
      same(repeated[i], matched[i], ['proof']);
      same(repeated[i].metrics, matched[i].metrics, ['validation', 'body', 'queries', 'indexes']);
      same(repeat[i], rows[i], ['proof', 'memberSlots', 'memberBlocks']);
      same(repeat[i].metrics, rows[i].metrics, ['partition', 'validation']);
    }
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
      'Both passes match all four historical exports, independent bindings and cold proofs',
    );
    console.log('Local timing criterion ' + (ok ? 'met' : 'missed'));
    const repeatable =
      Math.max(edits(rows), edits(repeat)) < Math.min(edits(matched), edits(repeated));
    console.log('Secondary timing criterion ' + (repeatable ? 'met' : 'missed'));
  } else console.log('Ten generated revisions match native, cold and decoded wire proofs');
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') compare('generated');
if (mode !== 'generated') compare('history');
