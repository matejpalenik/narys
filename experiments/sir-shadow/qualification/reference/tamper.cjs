"use strict";
// No write privileges on the archive under test. Exercise altered copies,
// failed signatures and cross-scope lookups, including a reused directory.
const { assert, fs, log, hash, I } = require("./baseline/env.cjs");
const { generateKeyPairSync } = require("node:crypto");
const { Blocks } = require("./blocks.cjs");
const { readNative } = require("./receipt.cjs");
const { select, decode, trusted } = require("./binding.cjs");
const { open } = require("./reader.cjs");
const { connect } = require("./direct.cjs");
const { budget, execute } = require("./requests.cjs");
const { checksum } = require("./tap.cjs");
const { accept } = require("./handoff.cjs");
const { S, OUT, SRCSTORE: dir } = process.env;
const i = Number(process.argv[2]);
const wrong = "f".repeat(64);
async function test() {
  const pin = select(dir, i);
  const db = new Blocks(dir);
  const rejected = [];
  const deny = (name, fn) => {
    assert.throws(fn, undefined, name);
    rejected.push(name);
  };
  try {
    const row = readNative(db, i);
    const bytes = Buffer.from(
      db.db.prepare("SELECT b FROM native_grants WHERE n=?").get(i).b,
    );
    assert.deepEqual(decode(bytes, row, i), pin);
    for (const [name, at] of [
      ["format", 0],
      ["ordered", 105],
      ["assembly", 137],
      ["prefix", 169],
      ["signature", bytes.length - 1],
    ]) {
      const altered = Buffer.from(bytes);
      altered[at] ^= 1;
      deny(name, () => decode(altered, row, i));
    }
    deny("short", () => decode(bytes.subarray(1), row, i));
    deny("slot", () => decode(bytes, row, i + 1));
    deny("validationPolicy", () => decode(bytes, row, i, trusted(), wrong));
    deny("implementation", () =>
      decode(bytes, row, i, { ...trusted(), implementation: wrong }),
    );
    deny("workspace", () =>
      decode(bytes, row, i, {
        ...trusted(),
        key: generateKeyPairSync("ed25519").publicKey,
      }),
    );
    for (const [name, value] of Object.entries({
      revision: wrong,
      root: wrong,
      indexRoot: wrong,
      m: { ...row.m, repository: "different/repository" },
      run: { ...row.run, id: "different" },
    }))
      deny(name, () => decode(bytes, { ...row, [name]: value }, i));
    if (i) deny("priorSlot", () => decode(bytes, readNative(db, i - 1), i - 1));
    const openOnly = open(dir, i, { pointOnly: true });
    try {
      deny("fullDirectory", () => Array.from(openOnly.files()));
    } finally {
      openOnly.db.close();
    }
    const hand = S + "/joins-" + i + "/handoff";
    if (fs.existsSync(hand)) {
      const packet = require("node:v8").deserialize(fs.readFileSync(hand));
      packet.snapshotId = pin.snapshotId;
      for (const lane of [packet.records, packet.relations])
        lane.data = lane.data.slice();
      assert.equal(checksum(packet), pin.mapChecksum);
      packet.records.data[0] ^= 1;
      packet.checksum = checksum(packet);
      deny("changedPrefixWithNewChecksum", () => accept(dir, pin, packet));
    }
    const q = JSON.parse(fs.readFileSync(S + "/cases-" + i)).find(
      (t) => t.q.kind === "page",
    ).q;
    const legacy = JSON.parse(
      fs
        .readFileSync(OUT + "/full.jsonl", "utf8")
        .trim()
        .split("\n")[i],
    ).legacy;
    for (const [name, replace] of Object.entries({
      legacyAlias: { snapshotId: legacy },
      wrongArchive: { content: wrong },
      wrongIndex: { root: wrong },
      wrongRev: { revision: wrong },
    })) {
      deny(name, () => connect(dir, dir, { ...pin, ...replace }, budget(q)));
    }
    if (i) {
      const prev = select(dir, i - 1);
      deny("crossRevision", () =>
        connect(dir, dir, { ...pin, snapshotId: prev.snapshotId }, budget(q)),
      );
      const old = JSON.parse(fs.readFileSync(S + "/cases-" + (i - 1))).find(
        (t) => t.q.kind === "page" && t.q.cursor && t.status === "ready",
      );
      if (old) {
        const stale = { ...old.q, snapshotId: pin.snapshotId },
          control = budget(stale);
        const c = connect(dir, dir, pin, control);
        try {
          const answer = await execute(c.reader, control, stale);
          assert.notEqual(answer.status, "ready");
          rejected.push("staleCursor");
        } finally {
          c.close();
        }
      }
    }
    log({ index: i, rejected });
  } finally {
    db.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
