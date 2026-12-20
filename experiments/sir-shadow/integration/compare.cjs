'use strict';
const assert = require('node:assert/strict');
const { I, hash } = require('../qualification/reference/baseline/env.cjs');

// Only raw SIR lookups have set-valued arrays. Never reorder any page,
// traversal, scene or inspector output returned by the Projection Engine.
function semantic(label, x) {
  if (['records', 'provenance'].includes(label)) return hash(I.serialize(x));
}
function compare(left, right) {
  assert.equal(left.length, right.length, 'truncated journey');
  return left.map((l, i) => {
    const r = right[i];
    assert.equal(l.label, r.label, 'different request');
    const status =
      l.error || r.error
        ? 'unserved'
        : l.status !== r.status
          ? 'different-status'
          : l.hash && l.hash === r.hash
            ? 'exact'
            : l.semantic && l.semantic === r.semantic && ['records', 'provenance'].includes(l.label)
              ? 'set-equal'
              : 'different';
    return { label: l.label, status, primary: l.error ?? l.status, shadow: r.error ?? r.status };
  });
}
module.exports = { semantic, compare };
