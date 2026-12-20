'use strict';
const assert = require('node:assert/strict');
const width = 32;

async function selectBatch(db, { space, n, aux, keys, limit }) {
  assert(
    Array.isArray(keys) &&
      keys.length >= 2 &&
      keys.length <= width &&
      new Set(keys).size === keys.length,
  );
  assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 24 * 1024 * 1024);
  const table = aux ? 'compat' : 'block';
  const { rows } = await db.query({
    name: 'fetch_many_' + table,
    // Refuse the entire set if it exceeds the remaining transfer budget.
    text:
      'select key, case when sum(octet_length(v)+32) over() <= $4 then v end as v from compact.' +
      table +
      ' where space=$1 and first_n<=$2 and key=any($3::bytea[])',
    values: [
      space,
      n,
      keys.map((k) => {
        assert.match(k, /^[0-9a-f]{64}$/);
        return Buffer.from(k, 'hex');
      }),
      limit,
    ],
  });
  return rows;
}

// The bridge transfers typed arrays. The normal Blocks reader checks the
// uncompressed digest and type before a value can enter its cache.
function ordered(keys, rows, limit) {
  assert.equal(rows.length, keys.length, 'incomplete batch');
  const found = new Map();
  for (const { key, v } of rows) {
    assert(
      key instanceof Uint8Array && key.byteLength === 32 && v instanceof Uint8Array,
      'invalid row',
    );
    limit -= key.byteLength + v.byteLength;
    assert(limit >= 0, 'oversize batch');
    const k = Buffer.from(key).toString('hex');
    assert(!found.has(k), 'duplicate row');
    found.set(k, v);
  }
  return keys.map((k) => {
    assert(found.has(k), 'missing row');
    return found.get(k);
  });
}
module.exports = { selectBatch, ordered, width };
