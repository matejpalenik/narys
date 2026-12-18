"use strict";
// Faults use the two-project control in a new private directory. No benchmark or application database is opened for writing.
const { assert, fs, log, hash } = require("./baseline/env.cjs");
const { DatabaseSync } = require("node:sqlite");
const { write } = require("./publish.cjs");
const { open } = require("./reader.cjs");
const { readNative } = require("./receipt.cjs");
const { Blocks } = require("./blocks.cjs");
const { input, revisions } = require("./baseline/source.cjs");
const { S, OUT } = process.env;
const dir = fs.mkdtempSync(S + "/failure-"),
  scratch = dir + "/candidate";
const stored = fs
  .readFileSync(OUT + "/packed.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse);
function check(count) {
  const db = new Blocks(scratch);
  try {
    assert.equal(
      db.db.prepare("SELECT count(*) n FROM revisions").get().n,
      count,
    );
    const p = readNative(db, count - 1);
    assert.equal(p.root, stored[count - 1].content);
    assert.equal(p.indexRoot, stored[count - 1].root);
    assert.throws(() => readNative(db, count), /absent receipt/);
    return hash(fs.readFileSync(scratch + "/blocks.sqlite"));
  } finally {
    db.close();
  }
}
async function run() {
  const x = input(revisions[0]),
    y = input(revisions[1]);
  assert(
    x.files.length < 30 && revisions.length === 4 && process.env.STUDY_TARGET,
  );
  const first = await write(x, scratch, dir + "/first", 0, {
    batch: 1,
    slots: 1,
  });
  assert.equal(first.content, stored[0].content);
  const before = check(1),
    aborted = [];
  for (const point of ["prefix", "frames", "indexes", "receipt"]) {
    const fault = (label) => {
      if (label === point) throw Error("interrupt-" + point);
    };
    await assert.rejects(
      write(y, scratch, dir + "/" + point, 1, { batch: 2, slots: 1, fault }),
      new RegExp("interrupt-" + point),
    );
    assert.equal(check(1), before);
    aborted.push(point);
  }
  await assert.rejects(write(y, scratch, dir + "/skip", 2), /noncontiguous/);
  assert.equal(check(1), before);
  const next = await write(y, scratch, dir + "/retry", 1, {
    batch: 2,
    slots: 1,
  });
  assert.equal(next.content, stored[1].content);
  assert.equal(next.root, stored[1].root);
  check(2);
  const test = new DatabaseSync(scratch + "/blocks.sqlite");
  const b = Buffer.from(
    test.prepare("SELECT b FROM revisions WHERE n=1").get().b,
  );
  b[300] ^= 1;
  test.prepare("UPDATE revisions SET b=? WHERE n=1").run(b);
  const db = new Blocks(scratch);
  try {
    assert.throws(() => readNative(db, 1));
    readNative(db, 0);
    const bytes = test
      .prepare("SELECT v FROM blocks WHERE k=?")
      .get(Buffer.from(first.content, "hex")).v;
    bytes[bytes.length >> 1] ^= 1;
    test
      .prepare("UPDATE blocks SET v=? WHERE k=?")
      .run(bytes, Buffer.from(first.content, "hex"));
  } finally {
    db.close();
    test.close();
  }
  assert.throws(() => open(scratch, 0, { privateView: true }));
  const a = open(S + "/persistent", 0),
    z = open(S + "/persistent", 3);
  try {
    const k = a.kept().next().value;
    const r = a.decode.record(k);
    assert.notEqual(a.snapshotId, z.snapshotId);
    assert.throws(
      () => z.get({ root: a.root, snapshotId: a.snapshotId, key: k, id: r.id }),
      /stale scope/,
    );
    assert.throws(
      () =>
        a.get({
          root: a.root,
          snapshotId: a.snapshotId,
          key: k,
          id: r.id + "x",
        }),
      /mismatched/,
    );
    assert.throws(
      () => a.excerpt(a.m.primary.s + ":" + a.m.primary.i),
      /absent excerpt/,
    );
  } finally {
    a.db.close();
    z.db.close();
  }
  log({
    aborted,
    originalBytesUnchanged: true,
    noncontiguousRejected: true,
    retryMatched: true,
    corruptionRejected: ["receipt", "content"],
    staleRejected: true,
    wrongIdRejected: true,
    missingExcerptRejected: true,
  });
  fs.rmSync(dir, { recursive: true });
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
