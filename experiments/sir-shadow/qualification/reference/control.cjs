"use strict";
const { analyze } = require("./analysis.cjs");
const { fs, assert, log } = require("./baseline/env.cjs");
const i = Number(process.argv[2]);
analyze(i, false)
  .then(({ metadata: m }) => {
    const ref = process.env.E + "/plain.jsonl";
    if (fs.existsSync(ref)) {
      const row = JSON.parse(
        fs.readFileSync(ref, "utf8").trim().split("\n")[i],
      );
      for (const k of [
        "stats",
        "retained",
        "retainedBytes",
        "spanBytes",
        "snapshotId",
        "sourceBytes",
        "physicalLines",
      ])
        assert.deepEqual(row[k], m[k]);
    }
    assert(m.assembly?.id && m.frontEndMs > 0);
    log(m);
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
