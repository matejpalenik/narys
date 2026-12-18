"use strict";
const { fs, hash, assert } = require("./baseline/env.cjs");
const { createHash } = require("node:crypto");
const { terms } = require("./bridge.cjs");
const { lanes } = require("./lanes.cjs");
const { dbOpen } = require("./ledger.cjs");
const { Native } = require("./native.cjs");
const { Blocks } = require("./blocks.cjs");
const { assemble } = require("./activate.cjs");
const { Prefixes } = require("./prefixes.cjs");
const { checksum } = require("./tap.cjs");
const { alias, series, stamp } = require("./identity.cjs");

function cleanIndex(view, dir, expected) {
  const stage = dir + "/fresh";
  fs.mkdirSync(stage, { mode: 0o700 });
  const db = new Blocks(stage, true);
  const metric = {
    changedFiles: 0,
    touched: 0,
    records: 0,
    relations: 0,
    coverage: 0,
    pages: 0,
  };
  try {
    db.begin();
    const actual = assemble(db, view, undefined, metric);
    assert.equal(actual, expected, "postings disagree with clean build");
    db.commit();
    return metric;
  } finally {
    db.close();
  }
}
function assertSame(a, b, k, i) {
  // This experiment intentionally checks producer order and original JSON
  // spelling, stronger than equality of the unordered content root.
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw Error("derivation mismatch " + k + " at " + i);
}
function inspectNative(view, x, dir, body, checks, indexRoot, mark = () => {}) {
  const { members, relations, coverage, contexts, meta, n, a, source } = lanes(
    view,
    x,
  );
  const {
    records,
    associations,
    coverage: cov,
    contexts: ctx,
    provenance,
    ...header
  } = body;
  assert.deepEqual(meta, { ...header, run: provenance.runs[0] });
  assert.equal(n, records.length);
  assert.equal(a, associations.length);
  assert.equal(a, provenance.associations.length);
  const { publishedClaims } = terms(),
    tags = new Prefixes(),
    streams = {};
  for (const k of [
    "records",
    "associations",
    "coverage",
    "contexts",
    "runs",
    "links",
  ])
    streams[k] = series();
  streams.runs.add(meta.run);
  const bytes = new Map(x.files.map((f) => [f.path, f.bytes]));
  const cited = new Set(),
    kept = new Set(),
    excerpts = createHash("sha256");
  const work = dbOpen(dir + "/manifest.db");
  try {
    work.exec("BEGIN");
    const native = new Native(work, dir, source);
    let i = 0,
      spanBytes = 0,
      retainedBytes = 0,
      verified = 0;
    for (const [r, stored] of members(true)) {
      assertSame(r, records[i], "records", i++);
      native.push(r);
      tags.add(0, r.id);
      streams.records.add(r);
      if (publishedClaims.has(r.kind))
        for (const id of r.evidenceIds) cited.add(id);
      if (stored !== null) assert.equal(r.kind, "SourceSpan");
      if (r.kind === "SourceSpan") {
        // The independent domain pass has already checked origin, hash,
        // granularity, coordinates and byte boundaries against this source.
        const exact = bytes
          .get(r.path)
          .subarray(r.startByte, r.endByteExclusive);
        excerpts.update(r.id);
        excerpts.update(hash(exact));
        verified++;
        spanBytes += exact.length;
        if (stored !== null) {
          assert(stored.equals(exact), "retained source mismatch");
          kept.add(r.id);
          retainedBytes += stored.length;
        }
      }
    }
    assert.equal(i, n);
    assert.equal(verified, checks.verified);
    native.seal();
    work.exec("COMMIT");
    mark("native-members");
    i = 0;
    for (const [q, support] of relations()) {
      assertSame(q, associations[i], "associations", i);
      assertSame(support, provenance.associations[i], "links", i++);
      tags.add(1, q.id);
      streams.associations.add(q);
      streams.links.add(support);
      for (const v of support.supports)
        for (const id of v.evidenceIds) cited.add(id);
    }
    assert.equal(i, a);
    // Deterministic intrinsic facts carry exactly their owner's evidence.
    assert.equal(kept.size, cited.size, "wrong retained set");
    for (const id of cited) assert(kept.has(id), "missing retained evidence");
    for (const [k, rows, expected] of [
      ["coverage", coverage(), cov],
      ["contexts", contexts(), ctx],
    ]) {
      i = 0;
      for (const v of rows) {
        assertSame(v, expected[i], k, i++);
        streams[k].add(v);
      }
      assert.equal(i, expected.length);
    }
    const assembly = native.final(
      { ...header, associations, coverage: cov, contexts: ctx },
      provenance.runs,
      provenance.associations,
      checks.facts.n,
    );
    const snapshotId = alias(assembly.id);
    checks.envelope(snapshotId);
    const table = tags.finish(x.origin),
      mapChecksum = table ? checksum({ ...table, snapshotId }) : null;
    const fingerprints = Object.fromEntries(
      Object.entries(streams).map(([k, s]) => [k, s.finish()]),
    );
    fingerprints.facts = checks.facts;
    mark("assembly-schema");
    const clean = cleanIndex(view, dir, indexRoot);
    mark("verified-index");
    return {
      assembly,
      snapshotId,
      lanes: fingerprints,
      ordered: stamp(header, fingerprints),
      verified,
      spanBytes,
      excerpts: excerpts.digest("hex"),
      retained: kept.size,
      retainedBytes,
      mapChecksum,
      clean,
      largestSubject: checks.largest,
    };
  } finally {
    work.close();
  }
}
module.exports = { inspectNative, cleanIndex };
