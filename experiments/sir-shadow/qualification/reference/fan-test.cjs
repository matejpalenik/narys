"use strict";
const { assert } = require("./baseline/env.cjs");
const { Edges } = require("./edges.cjs");
const { DatabaseSync } = require("node:sqlite");
const { at, scan } = require("./blocks.cjs");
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
const files = [
  { s: hex("first"), f: 0, n: 1 },
  { s: hex("second"), f: 1, n: 42000 },
];
const writer = new Edges(db, work, files);
for (let n = 41999; n >= 0; n--) {
  const p = { f: 1, n: n + 1, i: n },
    r = { f: 0, n: 0, i: 0 };
  writer.add(r, p, 2, 0, "inverse", p, "field");
  if (n % 7 === 0) writer.add(r, p, 3, 0, "inverse", p, "field");
}
writer.flush();
const desc = writer.file(files[0]);
assert.equal(writer.spills, 1);
const result = at(db, "edges", desc, 0);
let n = 0;
for (const item of scan(db, "overflow", result.inverse))
  assert.deepEqual(item, ["field", { s: files[1].s, i: n++ }]);
assert.equal(n, 42000);
work.close();
console.log(
  JSON.stringify({
    input: writer.total,
    distinct: n,
    spills: writer.spills,
    matched: true,
  }),
);
