"use strict";
// Faults target a disposable workspace. No changes to the archive under study.
const { assert, fs, log, I, worker } = require("./baseline/env.cjs");
const { input, revisions } = require("./baseline/source.cjs");
const { open } = require("./reader.cjs");
const { select } = require("./binding.cjs");
const { reproduce, shapeChecks, sequence } = require("./structural.cjs");
const { admit } = require("./gate.cjs");
const { inspectNative } = require("./audit-native.cjs");
const { revisionChecks, factIterator } = require("./bridge.cjs");
const { acquired, alias } = require("./identity.cjs");
const { SirGraphIntegrity } = worker(
  "@narys/semantic-model/domain/sir-graph-integrity",
);
const { SirControlFlow } = worker(
  "@narys/semantic-model/domain/sir-control-flow",
);
const { S, SRCSTORE } = process.env;
const dir = fs.mkdtempSync(S + "/failure-");
const archive = dir + "/store";
function staged() {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(archive);
  fs.copyFileSync(SRCSTORE + "/blocks.sqlite", archive + "/blocks.sqlite");
  const d = new DatabaseSync(archive + "/blocks.sqlite");
  try {
    d.exec("DROP TABLE IF EXISTS native_grants");
  } finally {
    d.close();
  }
}
async function test() {
  const x = input(revisions[0]);
  staged();
  const rejected = [];
  const deny = (name, fn, why) => {
    assert.throws(fn, why);
    rejected.push(name);
  };
  deny("beforeAdmission", () => select(archive, 0), /unadmitted/);
  deny("stagedReader", () => open(archive, 0), /unadmitted/);
  const nonces = shapeChecks();
  const body = reproduce(x),
    primary = body.records.find((r) => r.id === body.sourceRevisionId);
  const full = acquired(x);
  const source = revisionChecks();
  const original = source(body, full);
  assert(original.verified > 0);
  const fact = factIterator()(body, body.provenance.runs[0].id).next().value;
  assert(nonces.fact(fact));
  assert(!nonces.fact({ ...fact, supports: [] }));
  rejected.push("noSupport");
  const bad = {
    ...body,
    snapshotId: "urn:narys:sir:snapshot:" + "a".repeat(64),
    provenance: { ...body.provenance, facts: [] },
  };
  assert(nonces.envelope(bad));
  assert(!nonces.envelope({ ...bad, injected: true }));
  rejected.push("unexpectedField");
  const failedStream = sequence(body, nonces.fact);
  deny("factSkip", () => failedStream.facts[1], /nonsequential/);
  deny("undrained", () => failedStream.finish(), /drained/);
  deny("noSource", () =>
    source(body, { ...full, source: { read: () => undefined } }),
  );
  deny("badSourceBytes", () =>
    source(body, { ...full, source: { read: () => Buffer.from("changed") } }),
  );
  deny(
    "duplicate",
    () => source({ ...body, records: body.records.concat(primary) }, full),
    /Duplicate/,
  );
  const first = body.associations[0];
  assert(first);
  const missing = "urn:narys:sir:record:" + "0".repeat(64);
  const assoc = {
    ...first,
    targetId: missing,
    id: I.associationId(first.kind, first.sourceId, missing),
  };
  deny(
    "missingEndpoint",
    () => source({ ...body, associations: [assoc] }, full),
    /endpoint/,
  );
  const edge = body.records.find((r) => r.kind === "ControlFlowTransition");
  assert(edge);
  const altered = new Map(original.records);
  altered.set(edge.id, { ...edge, ownerId: primary.id });
  deny("foreignFlowOwner", () => new SirControlFlow(altered).verify());
  const r = body.records.find((v) => v.evidenceIds.length > 0);
  const alteredRecords = new Map(original.records);
  alteredRecords.set(r.id, { ...r, evidenceIds: [missing] });
  const snapshot = { ...bad, records: [...alteredRecords.values()] };
  deny("missingEvidence", () =>
    new SirGraphIntegrity(alteredRecords).verify(snapshot),
  );
  const view = open(archive, 0, { privateView: true });
  try {
    const pin = require("./receipt.cjs").readNative(view.db, 0);
    const rev = { ...body, records: [...body.records].reverse() };
    fs.mkdirSync(dir + "/reorder");
    deny(
      "differentOrder",
      () =>
        inspectNative(
          view,
          x,
          dir + "/reorder",
          rev,
          { verified: original.verified },
          pin.indexRoot,
        ),
      /derivation mismatch/,
    );
    const scope = {
      ...x,
      inventoryPaths: [...x.inventoryPaths, "unselected.ts"],
    };
    deny("differentInventory", () => require("./lanes.cjs").lanes(view, scope));
  } finally {
    view.db.close();
  }
  // Successful Jena checks alone are insufficient. Fail just before the
  // final SQLite commit and verify nothing can observe the rolled-back grant.
  await assert.rejects(
    admit(x, archive, 0, dir + "/abort", { interrupt: true }),
    /interrupted before visibility/,
  );
  deny("rolledBack", () => select(archive, 0), /unadmitted/);
  const approved = await admit(x, archive, 0, dir + "/retry");
  assert.equal(approved.snapshotId, select(archive, 0).snapshotId);
  assert.equal(approved.snapshotId, select(SRCSTORE, 0).snapshotId);
  log({ rejected, matchedRetry: true });
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
