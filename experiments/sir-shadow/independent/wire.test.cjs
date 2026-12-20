'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { collect } = require('../cross-repository/run.cjs');
const { exact } = require('./repeat.cjs');
const { pins } = require('./worker.cjs');
const { metadata } = require('./draft4.cjs');

const history = () => collect(path.join(__dirname, '../cross-repository/results/0'));
test('an original file with only a passing reordered diagnostic cannot qualify', () => {
  const prior = history();
  assert.notEqual(prior.cold[0].digest, prior.wire[0].digest);
  assert.equal(prior.cold[0].digest, prior.wire[0].producerOrder);
  assert.throws(() => exact(pins[0], prior, prior.cold), /original JSON/);
});
test('draft.4 emits producer order without altering nested values or private run metadata', () => {
  const header = Object.freeze({
    schemaVersion: '0.1.0-draft.4',
    analysisMode: 'repository-static',
    ontology: { z: 'σ', a: ['文', 'b'] },
    sourceRevisionId: 'rev–1',
    run: { id: 'r' },
  });
  const { run, ...head } = metadata(header);
  assert.equal(run, header.run);
  assert.equal(head.ontology, header.ontology);
  assert.equal(
    JSON.stringify(head),
    '{"schemaVersion":"0.1.0-draft.4","sourceRevisionId":"rev–1","analysisMode":"repository-static","ontology":{"z":"σ","a":["文","b"]}}',
  );
  for (const key of Object.keys(header)) {
    const incomplete = { ...header };
    delete incomplete[key];
    assert.throws(() => metadata(incomplete));
  }
  assert.throws(() => metadata({ ...header, schemaVersion: 'future' }));
  assert.throws(() => metadata({ ...header, anotherField: 'unsupported' }));
});
test('every digest, evidence lane, byte count and ordered revision is necessary', () => {
  const rows = history();
  // Pair the frozen semantic proofs with the observed export bytes for
  // this isolated checker test. The actual rerun verified both fresh arms.
  const bytes = require('node:fs')
    .readFileSync(path.join(__dirname, 'results/after/bytes.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  for (const [i, w] of rows.wire.entries()) {
    const current = bytes[i];
    assert.equal(w.revision, current.revision);
    Object.assign(w, {
      digest: current.streamed,
      original: current.file,
      readback: current.readback,
      encoded: current.encoded,
    });
  }
  assert.equal(exact(pins[0], rows, rows.cold).rawMismatches, 0);
  for (const change of [
    (w) => w.pop(),
    (w) => w.reverse(),
    (w) => w[0].encoded++,
    (w) => (w[0].readback = '0'.repeat(64)),
    (w) => (w[0].original = '0'.repeat(64)),
    (w) => (w[0].proof.excerpts = '0'.repeat(64)),
    (w) => (w[0].proof.lanes.records.digest = '0'.repeat(64)),
    (w) => (w[0].digest = w[0].readback = w[0].original = '0'.repeat(64)),
  ]) {
    const wire = structuredClone(rows.wire);
    change(wire);
    assert.throws(() => exact(pins[0], { ...rows, wire }, rows.cold));
  }
});
