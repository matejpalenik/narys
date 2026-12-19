'use strict';
const { assert, workspace } = require('./common.cjs');
const {
  PostgresSirDirectory,
} = require('../../../packages/shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-directory.ts');

// Isolated one-shot process. Observe the actual assigner and return the exact
// original value. Never call it a second time to synthesize a position.
async function capture(records, publish) {
  const result = new Float64Array(records.length);
  const target = PostgresSirDirectory.prototype,
    bind = target.bind;
  let seen = 0,
    key;
  target.bind = function (record, digest) {
    const position = bind.call(this, record, digest);
    assert.equal(this.workspace, workspace);
    key ??= this.key;
    assert.equal(this.key, key);
    assert.equal(records[seen]?.id, record.id);
    assert(Number.isSafeInteger(position) && position >= 0);
    result[seen++] = position;
    return position;
  };
  try {
    await publish();
    assert.equal(seen, records.length);
    assert(key);
    return { positions: result, key };
  } finally {
    target.bind = bind;
  }
}

// Independent audit. A position alone can never establish the public ID.
async function verify(pool, key, records, positions) {
  const total = (
    await pool.query('SELECT count(*)::int n FROM sir_record WHERE snapshot_pk=$1', [key])
  ).rows[0].n;
  assert.equal(total, records.length);
  assert.equal(total, positions.length);
  let batches = 0;
  for (let i = 0; i < total; i += 8192) {
    const ids = records.slice(i, i + 8192).map((r) => r.id);
    const offsets = Array.from(positions.subarray(i, i + ids.length));
    const {
      rows: [{ n }],
    } = await pool.query(
      `SELECT count(*)::int n
     FROM unnest($2::text[],$3::bigint[]) AS expected(id,pos)
     JOIN sir_record r ON r.snapshot_pk=$1 AND r.record_id=expected.id AND r.directory_position=expected.pos`,
      [key, ids, offsets],
    );
    assert.equal(n, ids.length, 'stored position mismatch');
    batches++;
  }
  return batches;
}
module.exports = { capture, verify };
