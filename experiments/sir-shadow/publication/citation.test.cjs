'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { checkSource, limit } = require('./citation.cjs');

function citation(code, status, extra = {}) {
  const bytes = Buffer.from('!' + code + '!');
  const fileSha256 = createHash('sha256').update(bytes).digest('hex');
  const location = { fileSha256, startByte: 1, endByteExclusive: bytes.length - 1 };
  return checkSource({ read: () => bytes }, { status, location, ...extra });
}
test('count Unicode code points at the wire threshold', () => {
  const text = '🔎'.repeat(limit);
  assert.throws(() => citation(text, 'too-large'), /within the wire limit/);
  assert.equal(citation(text + 'a', 'too-large'), 'too-large');
  assert.equal(citation(text, 'verified', { excerpt: text }), 'verified');
});
test('reject altered verified bytes and any disclosure after refusal', () => {
  assert.throws(() => citation('food', 'verified', { excerpt: 'f00d' }), assert.AssertionError);
  assert.throws(
    () => citation('a'.repeat(limit + 1), 'too-large', { excerpt: 'a' }),
    assert.AssertionError,
  );
  assert.throws(() => citation('b', 'unavailable', { excerpt: 'b' }), assert.AssertionError);
});
test('integrity failure can never count as a successful inspection', () => {
  assert.throws(() => citation('example', 'integrity-failure'), /unexpected citation status/);
});
