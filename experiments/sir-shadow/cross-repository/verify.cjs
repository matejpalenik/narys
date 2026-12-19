'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { targets } = require('./inputs.cjs');
const digest = /^[0-9a-f]{64}$/;
const fields = ['inputs', 'cold', 'first-writer', 'first', 'second-writer', 'second', 'wire'];
const same = (a, b, keys) => {
  for (const k of keys) {
    assert(Object.hasOwn(a, k) && Object.hasOwn(b, k), 'missing ' + k);
    assert.deepEqual(a[k], b[k], k + ' differs');
  }
};
function callsOf(row) {
  const keys = ['admissions', 'analyses', 'bodies', 'drafts', 'evidence', 'jena', 'schemas'];
  assert.deepEqual(Object.keys(row.calls).sort(), keys);
  for (const n of Object.values(row.calls)) assert(Number.isSafeInteger(n) && n >= 0);
}
function measured(row) {
  for (const k of ['ms', 'cpuMs', 'peakKiB', 'acquisitionMs'])
    assert(Number.isFinite(row[k]) && row[k] > 0, k);
}
function inputKind(x, prior) {
  if (!prior) return 'seed';
  if (x.selection !== prior.selection) return 'selected';
  return x.inventory !== prior.inventory ? 'inventory' : 'unchanged';
}
function full(cold, wire) {
  const { proof, calls } = cold;
  callsOf(cold);
  callsOf(wire);
  assert.equal(calls.drafts, 2);
  assert(Number.isInteger(cold.programs) && cold.programs >= 0);
  assert(cold.auditMs > 0 && wire.auditMs > 0);
  assert.equal(calls.admissions, 1);
  assert.equal(calls.analyses, 2);
  assert.equal(calls.jena, 1);
  assert(calls.evidence > 0 && calls.schemas > 0);
  assert.match(proof.assembly, /^urn:narys:sir:assembly:v1:[0-9a-f]{64}$/);
  assert.match(proof.snapshotId, /^urn:narys:sir:snapshot:[0-9a-f]{64}$/);
  assert.match(proof.ordered, digest);
  assert.match(proof.excerpts, digest);
  assert.match(cold.evidence.digest, digest);
  assert.equal(cold.evidence.n, proof.retained);
  assert(proof.verified >= proof.retained);
  for (const key of ['records', 'associations', 'coverage', 'contexts', 'runs', 'links', 'facts']) {
    const lane = proof.lanes[key];
    assert(Number.isSafeInteger(lane.n) && lane.n >= 0);
    assert.match(lane.digest, digest);
  }
  assert.equal(proof.lanes.links.n, proof.lanes.associations.n);
  assert.equal(proof.lanes.runs.n, 1);
  assert.equal(proof.lanes.contexts.n, 0);
  assert.equal(proof.lanes.facts.n, wire.factWitness.n);
  assert.match(wire.factWitness.witness, digest);
  assert(Object.values(wire.calls).every((n) => n === 0));
  same(cold, wire, ['inputScope', 'proof', 'evidence', 'encoded']);
  assert.match(cold.digest, digest);
  assert.match(wire.digest, digest);
  assert(wire.encoded > wire.prefixBytes && wire.prefixBytes > 0);
  assert.equal(wire.digest, wire.readback);
  assert.equal(wire.digest, wire.original);
  assert.equal(wire.producerOrder, cold.digest, 'content differs after header ordering');
}
function validate(row, w, wire, previous, basis, replayIndex) {
  const { lanes, retained, verified } = wire.proof;
  const { records, coverage, associations, facts } = lanes;
  same(w, wire, ['root', 'indexRoot']);
  same(row, wire, ['root', 'indexRoot', 'binding', 'inputScope']);
  for (const k of ['root', 'indexRoot', 'binding']) assert.match(row[k], digest);
  callsOf(row);
  assert(!('snapshotId' in row));
  assert.equal(row.calls.drafts + row.calls.admissions, 0);
  if (!w.reuse) assert.equal(w.members, records.n);
  assert.equal(w.blocks, (w.contentBlocks ?? 0) + (w.indexBlocks ?? 0));
  assert(Number.isSafeInteger(w.blocks) && w.blocks >= 0);
  assert(w.stageBytes >= 0 && w.archiveBytes > 0);
  assert(w.totalMs >= w.ms && w.setupMs >= 0);
  if (w.reuse) {
    assert(previous);
    same(previous, row, ['root', 'indexRoot']);
    assert.equal(row.kind, 'rebind');
    assert.equal(row.basis, basis);
    assert(!row.metrics && !row.proof);
    for (const k of [
      'blocks',
      'programs',
      'built',
      'visited',
      'skipped',
      'rebound',
      'emitted',
      'recounted',
      'verified',
      'encoded',
      'excerpts',
      'retained',
      'contributions',
      'payloadBytes',
    ])
      assert.equal(w[k], 0, k);
    assert(Object.values(row.calls).every((n) => n === 0));
    return;
  }
  assert.equal(row.kind, 'checked');
  assert.equal(row.calls.jena, 1);
  assert(!('snapshotId' in row.proof));
  const { replay: r, partition: p, validation: v, graph: g, queries: q } = row.metrics;
  assert.equal(r.index, replayIndex);
  same(w, r, [
    'root',
    'indexRoot',
    'revision',
    'built',
    'skipped',
    'visited',
    'programs',
    'rebound',
    'emitted',
    'members',
    'relations',
    'assessments',
    'contributions',
    'postings',
    'blocks',
    'recounted',
    'verified',
    'retained',
  ]);
  assert.equal(r.members, records.n);
  assert.equal(r.relations, associations.n);
  assert.equal(r.assessments, coverage.n);
  assert.equal(r.confirmed, w.blocks);
  assert.equal(r.positions.resident + r.positions.overflow, records.n);
  assert.equal(r.payloadBytes, 32 * r.confirmed);
  assert.equal(p.visited + p.omitted, records.n);
  assert.equal(g.subjects, p.visited);
  assert.equal(v.checkedRecords + v.reusedRecords, p.visited);
  assert.equal(v.checkedSubjects + v.reusedSubjects, p.visited);
  assert.equal(v.checkedFacts + v.reusedFacts + p.inherited, facts.n);
  assert.equal(p.changed + p.indirect + p.reused, p.owners);
  assert.equal(q.reused, 0);
  assert(q.executed > 0);
  assert.match(q.roster, digest);
  if (p.full) {
    assert.equal(p.visited, records.n);
    assert.equal(row.calls.analyses, 1);
    same(row.proof, wire.proof, ['assembly', 'retained', 'verified', 'excerpts']);
    assert.equal(row.proof.privateOrder, wire.privateOrder);
    for (const k of Object.keys(lanes))
      assert.deepEqual(row.proof.lanes[k], k === 'facts' ? wire.factWitness : lanes[k]);
  } else {
    assert(previous);
    assert.equal(row.calls.analyses, 0);
    assert.equal(row.proof.basis, previous.root);
    assert.match(row.proof.commitment, digest);
    assert.match(row.proof.current.witness, digest);
    assert.equal(row.proof.current.n + p.inherited, facts.n);
    assert.equal(row.metrics.coverage + p.hiddenCoverage, coverage.n);
    assert.deepEqual(row.proof.inventory, {
      records: records.n,
      associations: associations.n,
      coverage: coverage.n,
      facts: facts.n,
      verified,
      retained,
    });
  }
}
function compare(pin, count, rows) {
  for (const k of fields) assert.equal(rows[k].length, count, k + ' history incomplete');
  assert(Number.isSafeInteger(count) && count >= 2);
  const scopes = new Set(),
    bindings = new Set();
  const seen = new Set(),
    ids = new Set();
  const result = {
    repository: pin.repository,
    count,
    rawMismatches: 0,
    unchanged: 0,
    edits: 0,
    inventory: 0,
    sourceEdits: 0,
    fullFallbacks: 0,
  };
  let replayIndex = 0,
    basis;
  for (let i = 0; i < count; i++) {
    const x = rows.inputs[i],
      prior = rows.inputs[i - 1];
    assert.equal(x.repository, pin.repository);
    assert.match(x.revision, /^[0-9a-f]{40}$/);
    assert.match(x.tree, /^[0-9a-f]{40}$/);
    assert(!seen.has(x.revision));
    seen.add(x.revision);
    if (prior) assert.equal(x.parent, prior.revision);
    if (i === count - 1) assert.equal(x.revision, pin.tip);
    assert.equal(x.kind, inputKind(x, prior));
    for (const k of ['inputScope', 'problem', 'selection', 'inventory']) assert.match(x[k], digest);
    assert(!scopes.has(x.inputScope));
    scopes.add(x.inputScope);
    assert.equal(!!(x.changedSources + x.changedConfigs), ['selected', 'seed'].includes(x.kind));
    const hit = x.kind === 'unchanged';
    assert.equal(hit, x.problem === prior?.problem);
    assert.equal(x.index, i);
    for (const k of fields.slice(1)) {
      const row = rows[k][i];
      same(x, row, ['index', 'revision']);
      measured(row);
    }
    const c = rows.cold[i],
      wire = rows.wire[i];
    same(x, c, ['inputScope', 'problem']);
    full(c, wire);
    assert(!bindings.has(wire.binding));
    bindings.add(wire.binding);
    assert(i ? wire.sealMs === 0 : wire.sealMs > 0);
    if (c.digest !== wire.digest) result.rawMismatches++;
    assert(!ids.has(c.proof.snapshotId), 'public identity reused');
    ids.add(c.proof.snapshotId);
    if (hit) result.unchanged++;
    if (i && !hit) result.edits++;
    if (x.kind === 'inventory') result.inventory++;
    if (i && x.changedSources) result.sourceEdits++;
    for (const arm of ['first', 'second']) {
      const w = rows[arm + '-writer'][i],
        r = rows[arm][i];
      same(r, x, ['problem']);
      assert.equal(w.reuse, hit);
      validate(r, w, wire, rows[arm][i - 1], basis, replayIndex);
    }
    same(rows.first[i], rows.second[i], ['kind', 'calls', 'reads']);
    if (hit) same(rows.first[i], rows.second[i], ['basis']);
    else {
      same(rows.first[i], rows.second[i], ['proof']);
      same(rows.first[i].metrics, rows.second[i].metrics, ['partition', 'validation', 'queries']);
      if (i && rows.first[i].metrics.partition.full) result.fullFallbacks++;
      basis = x.revision;
      replayIndex++;
    }
    same(rows['first-writer'][i], rows['second-writer'][i], [
      'archiveBytes',
      'stageBytes',
      'payloadBytes',
      'blocks',
    ]);
  }
  return result;
}
function verify(root, list, count) {
  const { collect } = require('./run.cjs');
  const manifest = targets(fs.readFileSync(list, 'utf8'));
  const results = manifest.map((pin, i) =>
    compare(pin, count, collect(path.join(root, String(i)))),
  );
  for (const r of results) console.log(JSON.stringify(r));
  return results;
}
module.exports = { compare, verify };
if (require.main === module) {
  const [
    root = path.join(__dirname, 'results'),
    list = path.join(__dirname, 'targets.txt'),
    n = '10',
    flag,
  ] = process.argv.slice(2);
  const results = verify(root, list, Number(n));
  if (results.some((r) => r.rawMismatches)) {
    console.log(
      'Original wire criterion FAILED. Producer-order diagnostic matched. Keep the primary authoritative.',
    );
    if (flag === '--require-exact') process.exitCode = 1;
  } else console.log('Original and producer-order streams match.');
}
