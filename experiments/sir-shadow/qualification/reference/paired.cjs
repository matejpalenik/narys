"use strict";
// Compare both complete local paths on one input with independent empty stores.
// Execute each mode in a new process. No grant or cache crosses implementations.
const { worker, assert, log, fs } = require("./baseline/env.cjs");
const { input, revisions } = require("./baseline/source.cjs");
const { acquired, validators, operations } = require("./identity.cjs");
const { footprint } = require("./baseline/store.cjs");
const { S, OUT } = process.env;
const i = Number(process.argv[2]),
  mode = process.argv[3],
  x = input(revisions[i]);
const where = S + "/pair-" + i;
async function old() {
  const { extract } = require("../legacy/baseline/observe.cjs");
  const { publish } = require("../legacy/packed.cjs");
  const { activate } = require("../legacy/activate.cjs");
  const { SirSnapshot } = worker("@narys/semantic-model/domain/sir-snapshot");
  const { RetainedSourceEvidence } = worker(
    "@narys/semantic-model/domain/retained-source-evidence",
  );
  const expected = JSON.parse(
    fs
      .readFileSync(OUT + "/full.jsonl", "utf8")
      .trim()
      .split("\n")[i],
  );
  assert.equal(expected.revision, x.origin.revision);
  fs.mkdirSync(where);
  const store = where + "/prior",
    indexes = where + "/indexes";
  fs.mkdirSync(store);
  const t = performance.now();
  async function prepare() {
    const source = acquired(x),
      { deps, close } = await validators(x);
    const { d, tokens } = extract(x);
    const extractMs = performance.now() - t;
    try {
      const grant = await SirSnapshot.admitNative(
        d,
        expected.assembly,
        source,
        deps.ontology,
        {
          validate: (candidate) => deps.validate(candidate, d),
          reproduce: () => ({
            id: expected.assembly,
            snapshotId: expected.legacy,
          }),
        },
      );
      assert(SirSnapshot.isAdmitted(grant));
      const s = d.candidate(),
        retained = RetainedSourceEvidence.capture(s, source.source)
          .entries()
          .map((v) => [v.spanId, v.excerptSha256]);
      const {
        snapshotId,
        provenance: { facts, ...p },
        ...body
      } = s;
      return {
        extractMs,
        raw: { body: { ...body, provenance: p }, tokens, retained, snapshotId },
        ontology: operations(deps.ontology),
        assembly: d.assembly.id,
      };
    } finally {
      close();
    }
  }
  const { raw, extractMs, ontology, assembly } = await prepare();
  const admittedMs = performance.now() - t;
  const archived = publish(store, raw, x);
  const indexed = activate(
    indexes,
    store,
    0,
    { root: archived.root, snapshotId: raw.snapshotId },
    null,
  );
  return {
    extractMs,
    admittedMs,
    ms: performance.now() - t,
    peakKiB: process.resourceUsage().maxRSS,
    assembly,
    ontology,
    root: indexed.root,
    content: indexed.content,
    bytes: footprint(store).size + footprint(indexes).size,
  };
}
async function run() {
  const store = where + "/new";
  if (mode === "full") return old();
  if (mode === "write") {
    const w = await require("./publish.cjs").write(
      x,
      store,
      where + "/joins",
      0,
    );
    return {
      ms: w.totalMs,
      peakKiB: w.peakKiB,
      bytes: w.bytes,
      content: w.content,
      root: w.root,
    };
  }
  assert.equal(mode, "native");
  const g = await require("./gate.cjs").admit(x, store, 0, where + "/work");
  return {
    ms: g.ms,
    peakKiB: g.peakKiB,
    bytes: g.bytes,
    assembly: g.assembly,
    ontology: g.ontology,
    root: g.root,
    content: g.content,
    marks: g.marks,
  };
}
run()
  .then((r) => log({ index: i, mode, revision: x.origin.revision, ...r }))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
