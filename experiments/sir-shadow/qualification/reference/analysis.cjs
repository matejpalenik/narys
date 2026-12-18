"use strict";
const { Worker } = require("node:worker_threads"),
  path = require("node:path"),
  assert = require("node:assert/strict");
// Analysis and serving do not share an isolate. Only two transferable typed
// arrays and their small envelope survive analysis when capture is enabled.
function analyze(index, capture) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, "baseline/stream.cjs"), {
      workerData: { index, capture },
      execArgv: [
        "--import",
        path.resolve("apps/worker/node_modules/tsx/dist/loader.mjs"),
      ],
    });
    let received;
    worker.once("error", reject);
    worker.once("message", (m) => {
      received = { ...m, transferMs: performance.now() - m.at };
    });
    worker.once("exit", (status) => {
      if (status !== 0 || !received)
        return reject(Error("incomplete analysis"));
      resolve(received);
    });
  });
}
module.exports = { analyze };
