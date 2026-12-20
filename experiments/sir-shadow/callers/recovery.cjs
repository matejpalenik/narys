'use strict';
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { page } = require('./page.cjs');

// Only the controller has administrative access to this disposable
// recovery database. The application session remains a normal reader.
async function exercise(client, db, pin, targetId) {
  const key = randomBytes(32);
  const request = {
    snapshotId: pin.snapshot,
    targetId,
    context: { kind: 'contextless' },
    limit: 1,
  };
  const first = await page(client, key, request);
  assert(first.hasMore && first.scanned === 1);
  const resume = () => page(client, key, { ...request, cursor: first.cursor });
  const resumed = await resume();
  assert.equal(resumed.scanned, 1);
  assert.notEqual(first.cursor, resumed.cursor);
  await assert.rejects(
    page(client, key, { ...request, limit: 2, cursor: first.cursor }),
    /invalid cursor/,
  );
  const grant = (enabled) =>
    db.query('update compact.permit set enabled=$1 where space=$2', [enabled, pin.space]);
  await grant(false);
  try {
    await assert.rejects(resume(), /unavailable/);
  } finally {
    await grant(true);
  }
  assert.deepEqual(await resume(), resumed);
  const where = [pin.space, Buffer.from(pin.cache.callers.digest, 'hex')];
  const saved = await db.query('select v from compact.compat where space=$1 and key=$2', where);
  assert.equal(saved.rowCount, 1);
  const replace = (bytes) =>
    db.query('update compact.compat set v=$3 where space=$1 and key=$2', [...where, bytes]);
  try {
    await replace(Buffer.alloc(11));
    await assert.rejects(resume());
  } finally {
    await replace(saved.rows[0].v);
  }
  assert.deepEqual(await resume(), resumed);
  return {
    smallerWindow: true,
    resumeAfterRevocation: true,
    damagedRootRejected: true,
    restored: true,
  };
}
module.exports = { exercise };
