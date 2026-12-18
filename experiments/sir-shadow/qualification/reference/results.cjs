"use strict";
// Recalculate the comparison from aggregates without access to any source,
// compact database, checkout, trust material, request bodies, or TS loader.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { OUT, E } = process.env;
const read = (file, base = OUT) =>
  fs.readFileSync(base + "/" + file, "utf8").trim();
const rows = (name, base) =>
  read(name + ".jsonl", base)
    .split("\n")
    .map(JSON.parse);
const opt = (name, base = OUT) =>
  fs.existsSync(base + "/" + name + ".jsonl") ? rows(name, base) : null;
const optional = (name) =>
  fs.existsSync(OUT + "/" + name + ".json")
    ? JSON.parse(read(name + ".json"))
    : null;
const full = rows("full"),
  gates = rows("native"),
  writes = rows("packed"),
  checks = rows("check"),
  comparison = opt("reference-cases"),
  inspection = rows("inspection-run"),
  reject = rows("tamper"),
  exports4 = opt("export"),
  cold = opt("cold"),
  prior = opt("previous-full", E),
  oldStore = opt("previous-packed", E),
  oldReplay = opt("previous-replay", E),
  rss = optional("rss"),
  negative = optional("negative"),
  context = optional("context");
const revisions = read("revisions", E).split("\n");
for (const v of [
  full,
  gates,
  writes,
  checks,
  comparison,
  inspection,
  reject,
  exports4,
  cold,
  prior,
  oldStore,
  oldReplay,
].filter(Boolean)) {
  assert.equal(v.length, revisions.length);
  v.forEach((v, i) => assert.equal(v.index, i));
}
const inventory = JSON.parse(read("inventory.json"));
assert.equal(inventory.sqlite, "ok");
assert.equal(inventory.hashesMatch, true);
assert.equal(inventory.grants.bytes, 297 * revisions.length);
assert.equal(inventory.bindings.bytes, 512 * revisions.length);
assert.equal(inventory.after.files, 1);
assert.equal(new Set(gates.map((g) => g.implementation)).size, 1);
assert.equal(new Set(gates.map((g) => g.profile)).size, 1);
assert.equal(new Set(gates.map((g) => g.snapshotId)).size, revisions.length);
function sum(xs, fn) {
  return xs.reduce((a, x) => a + fn(x), 0);
}
const max = (xs, fn) => Math.max(0, ...xs.map(fn));
const view = full.map((f, i) => {
  const gate = gates[i],
    v = gate.report,
    w = writes[i],
    c = checks[i],
    j = inspection[i],
    e = exports4?.[i];
  for (const r of [gate, f, w]) assert.equal(r.revision, revisions[i]);
  assert.equal(gate.root, w.root);
  assert.equal(gate.content, w.content);
  assert.equal(gate.assembly, f.assembly);
  assert.equal(v.assembly.id, f.assembly);
  assert.equal(gate.ordered, v.ordered);
  assert.notEqual(f.snapshotId, f.legacy);
  assert.equal(gate.snapshotId, f.snapshotId);
  assert.equal(gate.mapChecksum, v.mapChecksum);
  assert.equal(gate.grantBytes, 297);
  assert.equal(gate.ontology.queries, f.ontology.queries);
  assert.equal(gate.ontology.checks, f.ontology.checks);
  for (const key of [
    "subjects",
    "triples",
    "written",
    "retained",
    "warm",
    "queries",
  ])
    assert.equal(gate.ontology.graph?.[key], f.ontology.graph?.[key]);
  assert(gate.ontology.queries > 0);
  assert.deepEqual(v.lanes, f.lanes);
  assert.equal(v.retained, f.retained);
  assert.equal(w.stats.retained, v.retained);
  assert.equal(v.retainedBytes, w.stats.logical);
  assert.equal(w.stats.records, v.lanes.records.n);
  assert.equal(v.clean.records, v.lanes.records.n);
  assert.equal(v.verified, w.stats.verified);
  assert.equal(v.spanBytes, w.stats.spanBytes);
  if (prior) {
    const a = prior[i],
      b = oldStore[i],
      h = oldReplay[i];
    assert.equal(a.revision, gate.revision);
    assert.equal(a.snapshotId, f.legacy);
    assert.equal(a.assembly.id, gate.assembly);
    assert.equal(h.assembly.id, gate.assembly);
    assert.equal(b.content, gate.content);
    assert.equal(b.root, gate.root);
    for (const [k, lane] of Object.entries(f.lanes)) {
      assert.deepEqual(a.stats[k], lane);
      assert.deepEqual(h.stats[k], lane);
    }
    assert.equal(v.excerpts, a.stats.excerpts);
    assert.equal(v.verified, a.stats.verified);
    assert.equal(v.retainedBytes, a.retainedBytes);
    assert.equal(v.retained, a.retained.n);
  }
  if (e) {
    assert.equal(e.legacy, f.legacy);
    assert.equal(e.assembly, f.assembly);
    assert.equal(e.ordered, gate.ordered);
    if (context) assert(e.roundtrip);
  }
  assert.equal(c.snapshotId, gate.snapshotId);
  assert.equal(j.snapshotId, f.snapshotId);
  assert.equal(c.results.length, f.cases);
  if (comparison)
    assert.deepEqual(
      c.results.map(({ stats, ...a }) => a),
      comparison[i].results,
      "control requests, statuses, bytes, payloads, reader traces or charges differ",
    );
  assert.deepEqual(j.results, f.results);
  if (gate.mapChecksum !== null)
    assert.equal(c.compat.checksum, gate.mapChecksum);
  if (cold) {
    const d = cold[i];
    assert.equal(d.snapshotId, c.snapshotId);
    assert.deepEqual(
      d.results.map(({ stats, ...a }) => a),
      c.results.map(({ stats, ...a }) => a),
    );
  }
  const faults = reject[i].rejected;
  for (const name of [
    "signature",
    "slot",
    "validationPolicy",
    "implementation",
    "workspace",
    "legacyAlias",
    "wrongIndex",
    "wrongArchive",
    "wrongRev",
  ])
    assert(faults.includes(name));
  if (i) assert(faults.includes("crossRevision"));
  const labels = {};
  let t = 0;
  for (const m of gate.marks) {
    labels[m.label] = m.ms - t;
    t = m.ms;
  }
  const mFull = rss?.["full-" + i],
    mNative = rss?.["native-" + i];
  if (rss) assert(mFull.withJvm && mNative.withJvm);
  return {
    revision: f.revision.slice(0, 7),
    records: v.lanes.records.n,
    facts: v.lanes.facts.n,
    associations: v.lanes.associations.n,
    contexts: v.lanes.contexts.n,
    coverage: v.lanes.coverage.n,
    verified: v.verified,
    retained: v.retained,
    triples: f.ontology.graph?.triples,
    queries: f.ontology.queries,
    fullMs: f.ms,
    writeMs: w.totalMs,
    gateMs: gate.ms,
    totalMs: gate.ms + w.totalMs,
    stages: labels,
    fullOntologyMs: f.ontologyMs,
    nativeOntologyMs: labels.ontology,
    exportMs: e?.ms,
    exportBytes: e?.encoded,
    writerKiB: w.peakKiB,
    gateKiB: gate.peakKiB,
    fullKiB: f.peakKiB,
    readerKiB: c.peakKiB,
    fullPairKiB: mFull && Math.max(mFull.pairKiB, f.peakKiB),
    nativePairKiB:
      mNative && Math.max(mNative.pairKiB, w.peakKiB, gate.peakKiB),
    physicalDelta: w.delta,
    additionalGrantPageBytes: gate.dbGrowth,
    archiveBlocks: w.archiveBlocks,
    indexBlocks: w.indexBlocks,
    readerMs: c.ms,
    handoffMs: c.compat.ms,
    scopeReads: c.results.length,
    probes: sum(c.results, (d) => d.steps),
    inspectionSelections: j.results.length,
    verifiedRetained: j.results.filter((r) => r.status === "verified").length,
    checks: reject[i].rejected.length,
    maxDecoded: max(c.results, (r) => r.stats.records),
    maxBlocks: max(c.results, (r) => r.stats.blocks),
  };
});
assert.equal(
  sum(writes, (w) => w.delta) + sum(gates, (g) => g.dbGrowth),
  inventory.after.size,
);
const totals = {};
for (const k of Object.keys(view[0]))
  if (typeof view[0][k] === "number") {
    totals[k] = (k.endsWith("KiB") || k.startsWith("max") ? max : sum)(
      view,
      (r) => r[k],
    );
  }
const stages = Object.fromEntries(
  Object.keys(view[0].stages).map((k) => [k, sum(view, (r) => r.stages[k])]),
);
const hashed = prior && sum(prior, (r) => r.physicalLines);
const pairRows = opt("paired");
let pair;
if (pairRows) {
  assert.deepEqual(
    pairRows.map((v) => v.mode),
    ["full", "write", "native"],
  );
  const [old, w, n] = pairRows;
  const base = gates.at(-1);
  for (const row of pairRows) {
    assert.equal(row.revision, base.revision);
    assert.equal(row.content, base.content);
    assert.equal(row.root, base.root);
  }
  for (const row of [old, n]) {
    assert.equal(row.assembly, base.assembly);
    assert.equal(row.ontology.checks, base.ontology.checks);
    assert.equal(row.ontology.graph?.triples, base.ontology.graph?.triples);
  }
  const m = rss?.["full-" + gates.length],
    v = rss?.["native-" + gates.length];
  const fullKiB = Math.max(old.peakKiB, m?.pairKiB ?? 0),
    nativeKiB = Math.max(w.peakKiB, n.peakKiB, v?.pairKiB ?? 0);
  pair = {
    revision: n.revision.slice(0, 7),
    fullMs: old.ms,
    fullAdmittedMs: old.admittedMs,
    writeMs: w.ms,
    gateMs: n.ms,
    totalMs: n.ms + w.ms,
    fullKiB,
    nativeKiB,
    fullNodeKiB: old.peakKiB,
    nativeNodeKiB: Math.max(n.peakKiB, w.peakKiB),
    fullBytes: old.bytes,
    nativeBytes: n.bytes,
    slowerPct: 100 * ((w.ms + n.ms) / old.ms - 1),
    lessResidentPct: 100 * (1 - nativeKiB / fullKiB),
  };
}
const result = {
  pair,
  count: view.length,
  view,
  totals,
  stages,
  inventory,
  priorAnalyzedLines: hashed,
  negative,
  context,
  hasColdComparison: !!cold,
  hasExport: !!exports4,
};
console.log(JSON.stringify(result, null, 2));
