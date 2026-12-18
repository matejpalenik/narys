"use strict";
const { assert } = require("./baseline/env.cjs");
const { Members } = require("./member-pages.cjs");
const { DatabaseSync } = require("node:sqlite");
const { all } = require("./blocks.cjs");
const { hex } = require("./baseline/store.cjs");
const work = new DatabaseSync(":memory:"),
  pages = new Map();
const db = {
  put(kind, value) {
    const id = hex(JSON.stringify([kind, value]));
    pages.set(id, value);
    return id;
  },
  get(kind, id) {
    return pages.get(id);
  },
};
const files = Array.from({ length: 72 }, (_, f) => ({ f, pages: [], n: 0 }));
function finish(r, final) {
  assert(final);
  return { id: null, number: r.number };
}
const members = new Members(db, work, files, finish);
function write(f, n, unresolved = false) {
  const v = files[f];
  for (let i = 0; i < n; i++) {
    const id = unresolved && i === 0 ? "future" : null;
    members.push(v, { id, number: v.n++ }, 70);
  }
}
// Full pending page, several untouched evictions, eviction and resumption,
// an exact multiple of 128, empty shard, then a late short tail.
write(0, 128, true);
for (let f = 1; f < 71; f++) write(f, f, f === 2);
write(1, 255);
write(0, 1);
members.finish();
assert.equal(members.retries, 2);
assert(members.spilled > 0);
for (const v of files)
  assert.deepEqual(
    [...all(db, "members", v.members)],
    Array.from({ length: v.n }, (_, number) => ({ id: null, number })),
  );
work.close();
console.log(
  JSON.stringify({
    files: files.length,
    records: files.reduce((n, f) => n + f.n, 0),
    deferred: members.retries,
    matched: true,
  }),
);
