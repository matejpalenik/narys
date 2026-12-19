'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { load, check } = require('./verify.cjs');

const cases = () => load(path.join(__dirname, 'results'), 'check');
for (const [issue, alter] of [
  [
    'wrong historical target',
    (r) => {
      r.reads[0].historical = false;
    },
  ],
  [
    'cross-version public ID',
    (r) => {
      r.reads[1].snapshotId = r.reads[2].snapshotId;
    },
  ],
  [
    'wrong order on second pass',
    (r) => {
      r.reads[0].passes[1].order = 'changed';
    },
  ],
  ['omitted read control', (r) => r.reads[1].faults.pop()],
  ['omitted publication barrier', (r) => r.writes[0].steps.pop()],
  [
    'unverified source',
    (r) => {
      r.reads[2].passes[1].verified = 0;
    },
  ],
  [
    'lost positions',
    (r) => {
      r.writes[0].offsetBytes -= 8;
    },
  ],
  [
    'extra unchanged blocks',
    (r) => {
      r.reads[1].prep.dataBlocks++;
    },
  ],
  [
    'fallback disguised as a match',
    (r) => {
      r.reads[0].passes[0].counts.association = { matched: 1, fallback: 0, 'primary-only': 0 };
    },
  ],
  [
    'missing probe',
    (r) => {
      r.reads[0].probes.last.returned = 0;
    },
  ],
]) {
  test('reject ' + issue, () => {
    const r = cases();
    alter(r);
    assert.throws(() => check(r), assert.AssertionError);
  });
}
test('report a budget or plan miss even with correct responses', () => {
  const r = cases();
  const pass = r.reads[0].passes[0];
  pass.pairedMs = [30, 150, 155];
  pass.combinedMax.statements = 401;
  pass.combinedOver.push('body');
  r.reads[0].probes.middle.scans[0].type = 'Seq Scan';
  assert.deepEqual(check(r).failures, [
    'combined-statements',
    'combined-work',
    'paired-p95',
    'unverified-plan-middle',
  ]);
});
