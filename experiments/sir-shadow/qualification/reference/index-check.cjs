"use strict";
// Compare an incrementally patched root with an independent clean database.
// Repeat the binding and disallow row traversal on unchanged content.
const { assert, fs, log } = require("./baseline/env.cjs");
const { activate } = require("./activate.cjs");
const { footprint } = require("./baseline/store.cjs");
const { S, OUT, SRCSTORE } = process.env;
const meta = fs
  .readFileSync(OUT + "/compact.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse);

const rows = fs
  .readFileSync(OUT + "/active.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse);
const i = Number(process.argv[2]),
  row = rows[i];
const scratch = fs.mkdtempSync(S + "/clean-");
const fresh = activate(scratch, SRCSTORE, i, meta[i], null);
assert.equal(fresh.root, row.root, "incremental and clean root");
assert.equal(fresh.content, row.content);
const before = footprint(scratch);
const same = activate(scratch, SRCSTORE, i, meta[i], row);
assert.equal(same.root, row.root);
assert.equal(same.delta, 0);
assert.deepEqual(footprint(scratch), before);
assert.equal(same.touched, 0);
assert.equal(same.rows, 0);
assert.equal(same.addedBlocks, 0);
if (i && meta[i - 1].root === row.content) {
  assert.equal(rows[i - 1].root, row.root);
  // Receipts may use a new SQLite page. The logical block increment is zero.
  assert.equal(
    row.metric.records + row.metric.relations + row.metric.coverage,
    0,
  );
  assert.equal(row.metric.touched, 0);
  assert.equal(row.archiveBlocks + row.indexBlocks, 0);
}
assert.throws(() =>
  activate(scratch, SRCSTORE, i, { ...meta[i], snapshotId: "wrong" }, null),
);
assert.throws(() =>
  activate(scratch, SRCSTORE, i, meta[i], { ...row, root: "0".repeat(64) }),
);
assert.deepEqual(footprint(scratch), before);
fs.rmSync(scratch, { recursive: true });
log({
  index: i,
  root: row.root,
  snapshotId: row.snapshotId,
  bytes: fresh.bytes,
  ms: fresh.ms,
  rows: fresh.rows,
  repeatMs: same.ms,
  repeatDelta: same.delta,
  matched: true,
  wrongSnapshotRejected: true,
  missingRootRejected: true,
});
