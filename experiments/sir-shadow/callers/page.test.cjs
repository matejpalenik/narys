'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { randomBytes } = require('node:crypto');
const { continuations, fragment } = require('./page.cjs');
const id = (n) => 'urn:narys:sir:record:' + String(n).padStart(64, '0');
const query = { snapshotId: 's', targetId: id(1), context: { kind: 'contextless' }, limit: 4 };
const scope = { workspaceId: 'w', headerDigest: 'd', sessionId: 'a', ...query };
test('continuations are opaque to other grants and bind every selection dimension', () => {
  const key = randomBytes(32);
  const anchor = [id(2), id(3)];
  const cursor = continuations(key, scope).issue(anchor);
  assert.deepEqual(continuations(key, scope).open(cursor), anchor);
  for (const changed of [
    { snapshotId: 't' },
    { targetId: id(4) },
    { limit: 3 },
    { workspaceId: 'x' },
    { sessionId: 'b' },
    { headerDigest: 'v' },
    { context: { kind: 'selected', ids: ['x'] } },
  ])
    assert.throws(
      () => continuations(key, { ...scope, ...changed }).open(cursor),
      /invalid cursor/,
    );
  assert.throws(() => continuations(randomBytes(32), scope).open(cursor), /invalid cursor/);
  for (const invalid of [
    '',
    null,
    'A'.repeat(10000),
    cursor + '=',
    cursor.slice(1),
    (cursor[0] === 'B' ? 'C' : 'B') + cursor.slice(1),
  ])
    assert.throws(() => continuations(key, scope).open(invalid), /invalid cursor/);
});
test('a missing index, wrong caller, absent site or missing evidence cannot stand for an empty page', async () => {
  const rows = [[id(2), id(3)]];
  const site = { kind: 'CallSite', id: id(3), callerId: id(2), evidenceIds: [id(4)] };
  const r = {
    incomingCalls() {
      assert.fail('unbounded inverse read');
    },
    records: () => [],
  };
  await assert.rejects(fragment(r, query, undefined, {}), /caller index/);
  for (const records of [
    [],
    [{ ...site, callerId: id(8) }],
    [{ ...site, id: id(1) }],
    [{ ...site, evidenceIds: [] }],
  ])
    await assert.rejects(
      fragment(
        { ...r, callerWindow: () => ({ rows }), records: () => records },
        query,
        undefined,
        {},
      ),
      /candidate/,
    );
});
