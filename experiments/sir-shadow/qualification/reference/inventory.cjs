"use strict";
const { assert, fs, log } = require("./baseline/env.cjs");
const { Blocks } = require("./blocks.cjs");
const { readNative } = require("./receipt.cjs");
const { readGrant, size: width } = require("./binding.cjs");
const { hex, footprint } = require("./baseline/store.cjs");
const { zstdDecompressSync } = require("node:zlib");
const { S, OUT } = process.env,
  dir = S + "/persistent";
const rows = fs
  .readFileSync(OUT + "/packed.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse);
const db = new Blocks(dir);
let blocks = 0,
  payload = 0,
  logical = 0;
try {
  for (const { k, v } of db.db.prepare("SELECT k,v FROM blocks").iterate()) {
    const raw = zstdDecompressSync(v, { maxOutputLength: 32 * 1024 * 1024 });
    assert.equal(hex(raw), Buffer.from(k).toString("hex"));
    blocks++;
    payload += k.length + v.length;
    logical += raw.length;
  }
  assert.equal(
    rows.reduce((n, r) => n + r.archiveBlocks + r.indexBlocks, 0),
    blocks,
  );
  assert.equal(
    rows.reduce((n, r) => n + r.archiveBytes + r.indexBytes, 0),
    payload,
  );
  assert.equal(
    db.db.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
  for (const [i, row] of rows.entries()) {
    const { revision, root, indexRoot, run } = readNative(db, i);
    assert.deepEqual(
      [i, revision, root, indexRoot],
      [row.index, row.revision, row.content, row.root],
    );
    const grant = readGrant(db, i);
    assert.deepEqual(
      [grant.revision, grant.content, grant.root],
      [revision, root, indexRoot],
    );
  }
  const bindings = db.db
    .prepare("SELECT count(*) n,sum(length(b)) AS bytes FROM revisions")
    .get();
  assert.equal(bindings.n, rows.length);
  assert.equal(bindings.bytes, 512 * rows.length);
  const size = footprint(dir);
  assert(!fs.existsSync(dir + "/bindings.bin"));
  const grants = db.db
    .prepare("SELECT count(*) n,sum(length(b)) AS bytes FROM native_grants")
    .get();
  assert.equal(grants.n, rows.length);
  assert.equal(grants.bytes, rows.length * width);
  log({
    blocks,
    payload,
    logical,
    bindings,
    grants,
    after: size,
    hashesMatch: true,
    sqlite: "ok",
  });
} finally {
  db.close();
}
