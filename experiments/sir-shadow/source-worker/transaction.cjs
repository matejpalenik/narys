'use strict';
const { app, assert } = require('../publication/common.cjs');
const { sql } = app('drizzle-orm');
// The existing append and catalog ports use fixed SQL with numbered pg
// parameters. Preserve each value as one parameter, including bytea arrays.
// Never pass SQL from the repository, a manifest or a caller into this adapter.
function inTransaction(tx) {
  return {
    query(text, params = []) {
      const fragments = text.split(/\$(\d+)/g).map((chunk, i) => {
        if (i % 2 === 0) return sql.raw(chunk);
        const slot = Number(chunk) - 1;
        assert(Object.hasOwn(params, slot), 'unbound SQL slot');
        return sql.param(params[slot]);
      });
      return tx.execute(sql.join(fragments, sql.empty()));
    },
  };
}

module.exports = { inTransaction };
