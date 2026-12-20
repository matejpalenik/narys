'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { read } = require('../payload-free/check.cjs');
const { expectSource, verify } = require('./check.cjs');
const dir = process.env.REHEARSAL_RESULTS ?? __dirname + '/results';
const jobs = read(dir, 'publications.jsonl');

test('paired histories cover every baseline, publication and excerpt', () => {
  const report = verify(dir);
  assert.equal(report.source.inputs, report.structural);
  assert.equal(report.source.retained, report.baseSpans);
});
function reject(label, mutate) {
  test(label, () => {
    const [checks] = read(dir, 'checks.json'),
      rows = read(dir, 'bases.jsonl');
    mutate(rows[0], rows, checks);
    // Repair the outer hash. A test must fail on the actual broken link.
    checks.baseRestart = hash('sha256', JSON.stringify(rows));
    assert.throws(() => expectSource(checks, rows, jobs), assert.AssertionError);
  });
}
reject('a duplicate base cannot replace a different revision', (b, rows) => {
  rows[1] = b;
});
reject('a stale input cannot inherit another commitment', (b, rows) => {
  b.input = rows[1].input;
});
reject('wrong content root despite matching row totals', (b) => {
  b.root = hash('sha256', b.root);
});
reject('wrong index root with unchanged records', (b) => {
  b.indexRoot = hash('sha256', b.indexRoot);
});
reject('swapped order across an otherwise equal inventory', (b) => {
  b.ordered = hash('sha256', b.ordered);
});
reject('missing source span', (b) => {
  b.retained.n--;
});
reject('wrong retained bytes at the right count', (b) => {
  b.retained.digest = hash('sha256', b.retained.digest);
});
reject('missing compatibility page', (b) => {
  b.compat.inserted--;
});
reject('changed physical content', (b) => {
  b.after.block.digest = hash('sha256', b.after.block.digest);
});
reject('an imported signed base cannot count as a fresh build', (b) => {
  b.shadow = b.primary;
});
reject('unverified visibility before commit', (b) => {
  b.hidden--;
});
reject('incomplete rollback coverage', (b, rows, c) => {
  c.appendFaults[0].interrupted.pop();
});
