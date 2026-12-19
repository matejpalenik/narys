'use strict';
const { session, adapt } = require('./adapter.cjs');
// Run the actual predecessor failure suite with the new validator.
// A retried generation must start cold even after a successful ontology
// check, and a real second check must use the new path.
const { fixture, change, replace } = adapt(
  '../admission/admission.test.cjs',
  [
    ["const { Session } = require('./session.cjs');", 'module.exports={fixture,change,replace};'],
    [
      'assert.equal(first.metrics.body.reused, 0);',
      'assert.equal(first.metrics.body.reused, 0); assert.equal(first.metrics.validation.reusedFacts,0); assert.equal(first.metrics.validation.reusedRecords,0);',
    ],
    [
      'const hit = await retry.validate(2, c);',
      'assert(edit.metrics.validation.reusedFacts>0); assert(edit.metrics.validation.reusedRecords>0); const hit = await retry.validate(2, c);',
    ],
  ],
  { Session: session() },
);

const { test } = require('node:test');
const assert = require('node:assert/strict');

test('an edit with a substituted in-file evidence slot fails the independent comparison', async (t) => {
  const { dir, a, b, gate } = fixture(t);
  change(dir, 1, (db, n) =>
    replace(db, n, 'members', (rows) => {
      const target = rows.find(
        (r) =>
          r.kind === 'ControlPoint' &&
          r.evidenceIds?.length === 1 &&
          Number.isInteger(r.evidenceIds[0]),
      );
      if (!target) return false;
      const slot = rows.findIndex((r, i) => r.kind === 'SourceSpan' && i !== target.evidenceIds[0]);
      if (slot === -1) return false;
      target.evidenceIds = [slot];
      return true;
    }),
  );
  const candidate = gate();
  const initial = await candidate.validate(0, a);
  assert(initial.metrics.validation.entries > 0);
  await assert.rejects(candidate.validate(1, b), /derivation mismatch records/);
  await assert.rejects(candidate.validate(1, b), /closed/);
});
