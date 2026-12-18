"use strict";
const fs = require("fs"),
  assert = require("node:assert/strict");
const read = (dir, name) =>
  fs
    .readFileSync(dir + "/" + name + ".jsonl", "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
const before = read(process.env.OUT, "check"),
  after = read(process.env.S, "cold");
assert.equal(before.length, after.length);
const checks = after.map((r, i) => {
  const v = before[i];
  assert.deepEqual(r.methods, v.methods);
  for (const [j, test] of r.results.entries()) {
    const { stats, ...next } = test,
      { stats: unused, ...prior } = v.results[j];
    assert.deepEqual(next, prior);
  }
  return {
    index: i,
    matched: r.results.length,
    rebuildMs: r.compat.ms,
    rebuildRSSKiB: r.compat.peakKiB,
    recordSlots: r.compat.records,
    relationSlots: r.compat.relations,
    bytes: r.compat.tableBytes,
    traceMs: r.ms,
  };
});
fs.writeFileSync(
  process.env.OUT + "/cold.json",
  JSON.stringify(checks, null, 2) + "\n",
);
console.log(checks.map((v) => [v.matched, v.rebuildMs]));
