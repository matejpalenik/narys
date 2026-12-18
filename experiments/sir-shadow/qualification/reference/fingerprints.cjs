"use strict";
// Reduce the in-memory control's private test vectors to safe comparisons.
// No cursor, repository, source text, request ID or graph payload is retained.
const fs = require("node:fs"),
  { createHash } = require("node:crypto");
const { E, S } = process.env;
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const revisions = fs
  .readFileSync(E + "/revisions", "utf8")
  .trim()
  .split("\n");
for (const index of revisions.keys()) {
  const cases = JSON.parse(fs.readFileSync(S + "/cases-" + index));
  const results = cases.map((c) => ({
    kind: c.q.kind,
    status: c.status,
    digest: c.digest,
    bytes: c.bytes,
    steps: c.steps.length,
    charges: c.charges,
    trace: digest(c.steps),
  }));
  console.log(JSON.stringify({ index, results }));
}
