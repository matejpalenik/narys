'use strict';
// Recompute published summaries from de-identified paired observations.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { reconcile, canonical, digest, lines } = require('./local.cjs');
const { witness } = require('../independent/report.cjs');
const { report } = require('./report.cjs');

function verify(dir, variant) {
  const file = (name) => path.join(dir, variant + '-' + name);
  const json = (name) => JSON.parse(fs.readFileSync(file(name + '.json'), 'utf8'));
  const proof = json('local');
  const { fields } = canonical(path.join(__dirname, '../callers/results'));
  for (const [name, value] of Object.entries(fields))
    assert.equal(proof.commitments[name], digest(value), 'prior commitment ' + name);
  assert.deepEqual(reconcile(proof.actualFrames, proof.issued), fields.frames);
  const pages = lines(file('pages.jsonl'));
  assert.equal(pages.length, fields.pins.length);
  assert.equal(digest(pages), proof.pageOrder);
  const pairs = lines(file('requests.jsonl'));
  const timers = json('timers');
  const summary = report({ pairs, timers });
  assert.deepEqual(summary, json('network'));
  assert.equal(timers.length, fields.repositories.length * 6);
  assert.equal(proof.revisions, fields.pins.length);
  assert.equal(
    proof.storage.total,
    fields.pins.reduce((sum, r) => sum + r.core + r.compatibility + r.manifest, 0),
  );
  assert.equal(proof.bytes, fields.wire.encoded);
  assert.deepEqual(proof.recovery, fields.recovery);
  assert.deepEqual(proof.unpaged, fields.count.unpaged);
  assert.deepEqual(proof.withCallerWindows, fields.count.withCallerWindows);
  assert.equal(
    proof.verified,
    fields.pins.reduce((sum, r) => sum + r.verified, 0),
  );
  assert.equal(
    proof.retained,
    fields.pins.reduce((sum, r) => sum + r.retained, 0),
  );
  for (const [id] of fields.repositories.entries())
    for (const delay of [2, 8, 25])
      for (const arm of ['scalar', variant]) {
        const timersForClient = timers.filter(
          (t) => t.id === id && t.arm === arm && t.delay === delay,
        );
        assert.equal(timersForClient.length, 1);
      }
  let matched = 0;
  for (const [i, pin] of fields.pins.entries()) {
    const { id, n } = pin;
    const page = pages[i];
    assert.equal(page.id, id);
    assert.equal(page.n, n);
    assert.equal(page.answers.length, fields.windows[i].repeats[0].pages);
    const at = pairs.filter((r) => r.id === id && r.n === n);
    const full = at.filter((r) => r.phase === 'full');
    const window = full.pop();
    assert.equal(window.label, 'window');
    assert.equal(window.hash, page.answers[0]);
    assert.equal(witness(full), pin.answers);
    assert(at.every((r) => r.phase !== 'full' || r.delay === 2));
    matched += full.length + 1;
    if (n === 0 || n === 9)
      for (const delay of [2, 8, 25]) {
        for (const phase of ['first', 'repeat']) {
          const selected = at.filter((r) => r.delay === delay && r.phase === phase);
          const expected = [full[0], full[1], window];
          if (page.answers.length > 1)
            expected.push({ label: 'continued', hash: page.answers[1], status: 'served' });
          assert.equal(witness(selected), witness(expected));
          matched += selected.length;
        }
      }
  }
  assert.equal(pairs.length, matched);
  return { proof, summary };
}

function verifyBoth(dir) {
  const first = verify(dir, 'batch');
  const second = verify(dir, 'evidence');
  assert.equal(first.proof.pageOrder, second.proof.pageOrder);
  assert.equal(first.summary.responses, second.summary.responses);
  assert.deepEqual(first.proof.commitments, second.proof.commitments);
  assert.equal(first.proof.storage.total, second.proof.storage.total);
  const q = second.summary.full.candidate.queries;
  return {
    pins: second.proof.revisions,
    responses: second.summary.responses,
    original: second.summary.full.scalar.queries,
    outer: first.summary.full.candidate.queries,
    evidence: q,
    pairedImprovement: second.summary.faster && q.p95 < first.summary.full.candidate.queries.p95,
    interactive: second.summary.interactive,
  };
}
module.exports = { verify, verifyBoth };
if (require.main === module)
  console.log(
    JSON.stringify(verifyBoth(process.argv[2] ?? path.join(__dirname, 'results')), null, 2),
  );
