"use strict";
const { assert, log, fs, hash, SirDraft, TS } = require("./baseline/env.cjs");
const { execute, budget } = require("./requests.cjs");
const { connect } = require("./direct.cjs");
const { S, SRCSTORE } = process.env;
const i = Number(process.argv[2]);
const dir = S + "/persistent",
  pin = require("./binding.cjs").select(dir, i);
const cases = JSON.parse(fs.readFileSync(S + "/cases-" + i));
function prohibit() {
  throw Error("full reconstruction prohibited");
}
function guard() {
  for (const k of [
    "deterministic",
    "assemble",
    "decode",
    "reconstruct",
    "structuralBody",
  ])
    if (typeof SirDraft[k] === "function") SirDraft[k] = prohibit;
  TS.prototype.extract = prohibit;
  require("./baseline/env.cjs").I.snapshotId = prohibit;
  require("./reader.cjs").restore = prohibit;
  for (const k of ["restore", "exportDraft"])
    require("./baseline/native.cjs")[k] = prohibit;
}
function fallback() {
  return require("./public-ids.cjs").prepare(SRCSTORE, pin);
}
async function check() {
  guard();
  const map = S + "/joins-" + i + "/handoff";
  function captured() {
    const x = require("node:v8").deserialize(fs.readFileSync(map));
    const { checksum } = require("./tap.cjs");
    assert.equal(x.content, pin.content);
    assert.equal(x.indexRoot, pin.root);
    // Small deserialized arrays can share a pooled, nontransferable slab.
    // Own exactly the typed views before transferring them to the bound reader.
    for (const lane of [x.records, x.relations]) {
      if (
        lane.data.byteOffset !== 0 ||
        lane.data.byteLength !== lane.data.buffer.byteLength ||
        require("node:worker_threads").isMarkedAsUntransferable(
          lane.data.buffer,
        )
      )
        lane.data = lane.data.slice();
    }
    x.snapshotId = pin.snapshotId;
    x.checksum = checksum(x);
    assert.equal(x.checksum, pin.mapChecksum);
    return require("./handoff.cjs").accept(SRCSTORE, pin, x);
  }
  const compat =
    process.argv[3] !== "cold" && fs.existsSync(map) ? captured() : fallback();
  const saved = [];
  const results = [],
    methods = {},
    t = performance.now();
  for (const [j, test] of cases.entries()) {
    const control = budget(test.q);
    const c = connect(SRCSTORE, dir, pin, control, { compat });
    try {
      const r = await execute(c.reader, control, test.q, true);
      assert.equal(r.steps.length, test.steps.length, "step count " + j);
      for (const [n, v] of test.steps.entries()) {
        assert.deepEqual(
          r.steps[n],
          v,
          "case " + j + " step " + n + " " + v[0],
        );
        methods[v[0]] = (methods[v[0]] ?? 0) + 1;
      }
      assert.deepEqual(r.charges, test.charges, "budget " + j);
      assert.equal(r.digest, test.digest, "response " + j);
      const stats = c.stats();
      const id = test.q.targetId ?? test.q.scope?.anchorId;
      const hint = id && c.locator(id);
      if (id && ["ready", "graph"].includes(r.status))
        assert(hint, "no anchor after successful read");
      saved.push(hint ?? null);
      results.push({
        kind: test.q.kind,
        status: r.status,
        digest: r.digest,
        bytes: r.bytes,
        steps: r.steps.length,
        charges: r.charges,
        trace: hash(JSON.stringify(r.steps)),
        stats,
      });
    } catch (e) {
      console.error("case", j, test.q.kind, test.q.scope?.kind);
      throw e;
    } finally {
      c.close();
    }
  }
  if (process.argv[3] !== "cold")
    fs.writeFileSync(S + "/hints-" + i, JSON.stringify(saved));
  log({
    index: i,
    snapshotId: pin.snapshotId,
    methods,
    compat: compat.stats,
    results,
    ms: performance.now() - t,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
if (require.main === module)
  check().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
function hints() {
  return JSON.parse(fs.readFileSync(S + "/hints-" + i));
}
module.exports = { hints, guard, dir, pin, cases, SRCSTORE, fallback };
