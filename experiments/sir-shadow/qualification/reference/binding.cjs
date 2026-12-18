"use strict";
// This separate local trust directory is never a database input. In the
// experiment it belongs to one workspace, repository and validation run.
const { assert, fs, hash, I, worker } = require("./baseline/env.cjs");
const { createPublicKey, verify } = require("node:crypto");
const { alias, pin } = require("./identity.cjs");
const { readNative } = require("./receipt.cjs");
const { Blocks } = require("./blocks.cjs");
const { registry, policy } = require("./baseline/codec.cjs");
const header = Buffer.from("NATIVE01"),
  digest = /^[a-f0-9]{64}$/;
const validationPolicy = hash(
  I.serialize([
    "deterministic-structure-v1",
    "native-check-v1",
    "all-shapes-and-queries",
    policy,
    registry,
    pin(),
    worker("@narys/semantic-model/snapshot.schema.json").$id,
  ]),
);
function binding(native, i) {
  return hash(
    I.serialize(
      [
        "native-scope-v1",
        i,
        native.m.repository,
        native.revision,
        native.run,
        native.root,
        native.indexRoot,
      ],
      "preserve",
    ),
  );
}
function message(info) {
  const fields = [
    info.profile,
    info.bound,
    info.scope,
    info.ordered,
    info.assembly.slice(-64),
    info.mapChecksum ?? "0".repeat(64),
    info.implementation,
  ];
  I.decodeAssemblyId(info.assembly);
  for (const v of fields) assert.match(v, digest);
  return Buffer.concat([
    header,
    Buffer.from([Number(info.mapChecksum !== null)]),
    ...fields.map((v) => Buffer.from(v, "hex")),
  ]);
}
const size = header.length + 1 + 32 * 7 + 64;
function trusted() {
  const dir = process.env.S + "/trust";
  return {
    key: createPublicKey(fs.readFileSync(dir + "/verify.pem")),
    implementation: fs.readFileSync(dir + "/release", "utf8").trim(),
  };
}
function decode(raw, native, i, trust = trusted(), profile = validationPolicy) {
  const buf = Buffer.from(raw);
  assert.equal(buf.length, size, "binding width");
  const text = buf.subarray(0, -64);
  assert(
    verify(null, text, trust.key, buf.subarray(-64)),
    "invalid admission signature",
  );
  assert(
    buf.subarray(0, 8).equals(header) && buf[8] <= 1,
    "unsupported native grant",
  );
  const get = (n) => buf.subarray(9 + 32 * n, 9 + 32 * (n + 1)).toString("hex");
  assert.equal(get(0), profile, "validation policy mismatch");
  assert.equal(
    get(1),
    binding(native, i),
    "different receipt, roots or revision",
  );
  assert.equal(
    get(6),
    trust.implementation,
    "different validation implementation",
  );
  assert(buf[8] || get(5) === "0".repeat(64));
  const assembly = "urn:narys:sir:assembly:v1:" + get(4);
  return Object.freeze({
    index: i,
    revision: native.revision,
    content: native.root,
    root: native.indexRoot,
    snapshotId: alias(assembly),
    scope: get(2),
    ordered: get(3),
    assembly,
    mapChecksum: buf[8] ? get(5) : null,
    profile: get(0),
    implementation: get(6),
  });
}
function readGrant(db, i, native = readNative(db, i)) {
  if (
    !db.db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='native_grants'",
      )
      .get()
  )
    throw Error("unadmitted revision");
  const raw = db.db.prepare("SELECT b FROM native_grants WHERE n=?").get(i)?.b;
  if (!raw) throw Error("unadmitted revision");
  return decode(raw, native, i);
}
function select(dir, i) {
  const db = new Blocks(dir);
  try {
    return readGrant(db, i);
  } finally {
    db.close();
  }
}
module.exports = {
  message,
  size,
  readGrant,
  select,
  binding,
  validationPolicy,
  decode,
  trusted,
};
