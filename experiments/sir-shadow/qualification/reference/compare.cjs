"use strict";
const { assert, fs } = require("./baseline/env.cjs");
function check(full, x) {
  for (const key of [
    "records",
    "associations",
    "contexts",
    "coverage",
    "facts",
    "links",
    "runs",
    "excerpts",
    "verified",
    "snapshotId",
  ])
    assert.deepEqual(x.stats[key], full.stats[key], key);
  assert.deepEqual(x.stats, full.stats);
  for (const key of ["id", "pages", "blocks", "explicitFacts"])
    assert.equal(x.assembly[key], full.assembly[key], key);
  for (const key of ["spanBytes", "retained", "retainedBytes"])
    assert.deepEqual(x[key], full[key], key);
  const file = process.env.E + "/measured.jsonl";
  if (fs.existsSync(file)) {
    const prior = JSON.parse(
      fs.readFileSync(file, "utf8").trim().split("\n")[full.index],
    );
    assert.equal(prior.captured.checksum, x.mapChecksum);
  }
}
module.exports = { check };
