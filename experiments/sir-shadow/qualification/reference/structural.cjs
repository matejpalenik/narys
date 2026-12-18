"use strict";
const { worker, I, TS, SirDraft, assert } = require("./baseline/env.cjs");
const { revisionChecks, factIterator } = require("./bridge.cjs");
const { SirControlFlow } = worker(
  "@narys/semantic-model/domain/sir-control-flow",
);
const { SirGraphIntegrity } = worker(
  "@narys/semantic-model/domain/sir-graph-integrity",
);
const { SirProvenance } = worker("@narys/semantic-model/domain/sir-provenance");
const { SirSnapshotSchema } = worker(
  "@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema",
);
const schema = worker("@narys/semantic-model/snapshot.schema.json");
const { series, acquired } = require("./identity.cjs");
// One isolated process. Stop the independent monolithic analyzer at the
// structural producer boundary, before draft creation. Never return a draft.
function reproduce(x) {
  const original = SirDraft.deterministic,
    stop = Symbol("structural output");
  let output;
  SirDraft.deterministic = (body) => {
    assert(!output && !("snapshotId" in body) && !("facts" in body.provenance));
    assert.equal(body.provenance.runs.length, 1);
    output = I.freeze(body);
    throw stop;
  };
  try {
    new TS().extract(x);
    throw Error("missing analyzer boundary");
  } catch (e) {
    if (e !== stop) throw e;
    return output;
  } finally {
    SirDraft.deterministic = original;
  }
}
function shapeChecks() {
  // Reuse the repository's Ajv configuration, complete envelope, item
  // fragments, unique-items rules and disjoint kind discriminators.
  const { ajv } = new SirSnapshotSchema(),
    defs = schema.$defs;
  const dispatch = { type: "object", discriminator: { propertyName: "kind" } };
  const envelope = ajv.compile({
    ...schema,
    $id: schema.$id + ":shadow-generator-v1",
    $defs: {
      ...defs,
      SirRecord: { ...defs.SirRecord, ...dispatch },
      Association: { ...defs.Association, ...dispatch },
    },
  });
  const items = defs.Snapshot.properties.provenance.properties.facts;
  assert.deepEqual(items, {
    type: "array",
    items: { $ref: "#/$defs/FactProvenance" },
    uniqueItems: true,
    minItems: 0,
  });
  const fact = ajv.getSchema(schema.$id + "#/$defs/FactProvenance");
  assert(fact);
  return { envelope, fact };
}
// The original integrity validator reads facts[index++] and checks length
// at completion. Refuse skips, rewinds, duplicates or partial consumption.
// Subjects are unique (established by the domain) and contiguous. A set of
// predicate + object within that subject covers uniqueItems across the stream.
function sequence(body, validate) {
  const generate = factIterator();
  const iter = generate(body, body.provenance.runs[0].id);
  const stats = series();
  let count = 0,
    last,
    seen,
    done = false,
    largest = 0;
  const facts = new Proxy(Object.create(null), {
    get(_, key) {
      if (key === "length") {
        if (!done) assert(iter.next().done, "extra structural assertions");
        done = true;
        return count;
      }
      if (done || key !== String(count))
        throw Error("nonsequential fact access");
      const { done: end, value: v } = iter.next();
      if (end || !validate(v)) throw Error("missing or malformed fact");
      if (last !== v.subjectId) {
        last = v.subjectId;
        seen = new Set();
      }
      const k = JSON.stringify([v.predicateIri, v.object]);
      if (seen.has(k)) throw Error("duplicate fact");
      seen.add(k);
      largest = Math.max(largest, seen.size);
      count++;
      stats.add(v);
      return v;
    },
  });
  return {
    facts,
    finish() {
      assert(done, "facts not drained");
      return { facts: stats.finish(), largest };
    },
  };
}
function integrity(body, x, mark = () => {}) {
  assert.equal(body.analysisMode, "repository-static");
  assert.equal(body.provenance.runs.length, 1);
  for (const r of body.records) {
    if (r.identity.policy === "fixture") throw Error("fixture");
    if (r.kind === "SourceRevision")
      assert.equal(r.id, body.sourceRevisionId, "unsupported dependency");
  }
  for (const a of body.provenance.associations)
    for (const v of a.supports) assert.equal(v.basis, "deterministic");
  const check = shapeChecks();
  const { records, links, verified } = revisionChecks()(body, acquired(x));
  new SirControlFlow(records).verify();
  mark("identities-source-flow");
  const seq = sequence(body, check.fact);
  const graph = {
    ...body,
    provenance: { ...body.provenance, facts: seq.facts },
  };
  const recipe = new SirProvenance(records, links).verifyGenerated(
    graph,
    new SirGraphIntegrity(records),
    () => undefined,
    new WeakMap(),
  );
  const stats = seq.finish();
  assert.deepEqual(recipe, {
    defaultRun: stats.facts.n ? body.provenance.runs[0].id : null,
    explicit: [],
  });
  mark("graph-provenance");
  return {
    verified,
    ...stats,
    envelope(snapshotId) {
      if (
        !check.envelope({
          ...body,
          snapshotId,
          provenance: { ...body.provenance, facts: [] },
        })
      )
        throw Error(
          "invalid envelope " +
            JSON.stringify(check.envelope.errors?.slice(0, 1)),
        );
    },
  };
}
module.exports = { reproduce, integrity, shapeChecks, sequence };
