"use strict";
const { worker, app, I, assert, hash, fs } = require("./baseline/env.cjs");
const { createHash } = require("node:crypto");
const pins = app("@narys/projection/scoped-policy-pins.json");
const base = "urn:narys:sir:snapshot:";
function alias(assembly) {
  I.decodeAssemblyId(assembly);
  // The existing engine checks the wire syntax. Only this offline adapter
  // interprets this digest. Never return it as a draft.4 document ID.
  return base + hash("narys:private:projection:assembly:v1\0" + assembly);
}
function series() {
  const h = createHash("sha256");
  let n = 0;
  return {
    add(v) {
      h.update(JSON.stringify(v) + "\n");
      n++;
    },
    finish() {
      return { n, digest: h.digest("hex") };
    },
  };
}
function fingerprint(rows) {
  const stream = series();
  for (const v of rows) stream.add(v);
  return stream.finish();
}
function stamp(meta, lanes) {
  return hash(
    "narys:private:ordered:v1\0" + I.serialize([meta, lanes], "preserve"),
  );
}
function scope(x) {
  const { inputRows } = require("./baseline/native.cjs");
  return hash(
    I.serialize(
      [x.origin, x.startedAt, x.workspaceRoots ?? [], inputRows(x)],
      "preserve",
    ),
  );
}
function pin() {
  return { policy: pins.policyDigest, version: pins.version };
}
function acquired(x) {
  const files = new Map(x.files.map((f) => [f.path, f.bytes]));
  const { repository, revision } = x.origin;
  return {
    primary: x.origin,
    dependencies: [],
    source: {
      read: (o, p) =>
        o.revision === revision && o.repository === repository
          ? files.get(p)
          : undefined,
    },
  };
}
const { CanonicalExtractionComponents } = worker(
  "./src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts",
);
async function validators(x) {
  assert(process.env.NARYS_JENA_BIN, "set NARYS_JENA_BIN");
  const components = await CanonicalExtractionComponents.load(process.cwd());
  const validationScope = Object.freeze({ repository: x.origin.repository });
  const deps = components.admission({
    jena: process.env.NARYS_JENA_BIN,
    validationScope,
  });
  return {
    deps,
    close: () => deps.ontology.constructor.release(validationScope),
  };
}
function operations(ontology) {
  const g = ontology.graphChecks,
    c = ontology.checks;
  assert(
    c && c.executed.length && c.reused.length === 0,
    "expected all cold integrity queries",
  );
  return {
    queries: c.executed.length,
    checks: hash(I.serialize(c.executed)),
    graph: g ?? null,
    shapeMs: ontology.shapeChecks?.validationMs,
  };
}
module.exports = {
  acquired,
  alias,
  scope,
  stamp,
  series,
  fingerprint,
  pin,
  validators,
  operations,
};
