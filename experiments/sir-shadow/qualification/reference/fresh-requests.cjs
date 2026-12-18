"use strict";
const { app, fs } = require("./baseline/env.cjs");
const { execute, budget } = require("./requests.cjs");
const { workload } = require("./workload.cjs");
const { InMemoryStructureFacts } = app(
  "@narys/projection/in-memory-structure-facts",
);
async function requests(s, i) {
  let active;
  const reader = new InMemoryStructureFacts(s, {
    charge: (...params) => active.charge(...params),
  });
  const cases = [];
  await workload(s, async (q) => {
    active = budget(q);
    const a = await execute(reader, active, q, true);
    cases.push({
      q,
      steps: a.steps,
      digest: a.digest,
      status: a.status,
      bytes: a.bytes,
      charges: a.charges,
    });
    return a.res;
  });
  fs.writeFileSync(process.env.S + "/cases-" + i, JSON.stringify(cases), {
    flag: "wx",
    mode: 0o600,
  });
}
module.exports = { requests };
