"use strict";
const { assert } = require("./baseline/env.cjs");
const { pack, width } = require("./baseline/store.cjs");
const { ledger, salt } = require("./directory.cjs");
function readNative(db, index) {
  assert(Number.isSafeInteger(index) && index >= 0);
  const raw = db.db.prepare("SELECT b FROM revisions WHERE n=?").get(index)?.b;
  if (!raw || raw.length !== width) throw Error("absent receipt");
  const b = Buffer.from(raw),
    v = JSON.parse(b.subarray(4, 4 + b.readUInt32BE(0)));
  assert(b.equals(pack(v)), "damaged receipt");
  const [format, root, revision, indexRoot, run] = v;
  assert.equal(format, 3);
  assert.equal(ledger(db).lookup(root), indexRoot, "index mismatch");
  const m = db.get("manifest", root),
    idx = db.get(salt, indexRoot);
  assert.equal(idx.content, root);
  assert.equal(m.files, idx.files);
  assert(m.version === run.producerVersion && m.producer === run.producer);
  return { root, revision, indexRoot, run, idx, m };
}
module.exports = { readNative };
