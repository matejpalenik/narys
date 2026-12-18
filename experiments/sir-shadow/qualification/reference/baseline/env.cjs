"use strict";
const path = require("node:path");
const { createRequire } = require("node:module");
const worker = createRequire(path.resolve("apps/worker/package.json"));
const app = createRequire(path.resolve("apps/narys/package.json"));
const { CanonicalIdentity: I } = worker(
  "@narys/semantic-model/domain/canonical-identity",
);
const { SirDraft } = worker("@narys/semantic-model/domain/sir-draft");
const { SirRdfStatements: R } = worker(
  "@narys/semantic-model/domain/sir-rdf-statements",
);
const { TypeScriptSirAnalysis: TS } = worker(
  "./src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis.ts",
);
const M = worker("@narys/semantic-model/admission-mapping.json");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const hash = (x) =>
  require("node:crypto").createHash("sha256").update(x).digest("hex");
const ms = (start) => Math.round(performance.now() - start);
const log = (obj) => console.log(JSON.stringify(obj));
const clock = "2026-12-16T00:00:00.000Z";
module.exports = {
  app,
  worker,
  I,
  SirDraft,
  R,
  TS,
  M,
  assert,
  fs,
  path,
  hash,
  ms,
  log,
  clock,
};
