'use strict';
const { assert, hash } = require('../publication/common.cjs');
const { createHash } = require('node:crypto');
const { I } = require('../qualification/reference/baseline/env.cjs');

// Offline only. Compare every indexed location and retained byte, including
// absence and extras. The online inspector continues to fetch one excerpt.
async function retained(pool, seal, check) {
  const rows = (
    await pool.query(
      `select span_id,revision_id,location_json, e.excerpt_sha256, coalesce(e.bytes,b.bytes) as bytes
 from sir_retained_excerpt e left join sir_excerpt_block b
 on b.workspace_id=e.block_workspace_id and b.excerpt_sha256=e.excerpt_sha256
 where snapshot_pk=$1 order by span_id collate "C"`,
      [seal.snapshotKey],
    )
  ).rows;
  const h = createHash('sha256');
  let bytes = 0;
  for (const r of rows) {
    check?.(r);
    const actual = r.bytes;
    assert.equal(hash(actual), r.excerpt_sha256);
    bytes += actual.length;
    h.update(
      I.serialize([r.span_id, r.revision_id, r.location_json, r.excerpt_sha256], 'preserve'),
    );
  }
  return { count: rows.length, bytes, digest: h.digest('hex') };
}
async function excerpts(pool, seal, view) {
  const kept = new Map();
  for (const key of view.kept()) {
    const span = view.decode.record(key);
    assert(!kept.has(span.id));
    kept.set(span.id, key);
  }
  const proof = await retained(pool, seal, (r) => {
    const key = kept.get(r.span_id);
    assert(key && kept.delete(r.span_id));
    const s = view.decode.record(key);
    assert.equal(s.revisionId, r.revision_id);
    const {
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    } = s;
    // Match the JSON wire, where absent optional coordinates are omitted.
    const location = JSON.parse(
      JSON.stringify({
        origin: view.origin,
        span: {
          path,
          fileSha256,
          startByte,
          endByteExclusive,
          startLine,
          endLine,
          startColumn,
          endColumn,
        },
      }),
    );
    assert.deepEqual(location, r.location_json);
    const actual = view.excerpt(key);
    assert(actual.equals(r.bytes));
  });
  assert.equal(kept.size, 0);
  return proof;
}
module.exports = { excerpts, retained };
