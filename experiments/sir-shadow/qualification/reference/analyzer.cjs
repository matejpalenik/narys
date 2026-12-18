"use strict";
const { parentPort, workerData } = require("node:worker_threads");
const { fs, assert } = require("./baseline/env.cjs");
const { plan, collect } = require("./planner.cjs");
const { analyzeGroup } = require("./task.cjs");
const { Residency } = require("./residency.cjs");
const { Sender } = require("./wire.cjs");
const { folder, input, batch, q, reuse } = workerData;
const start = performance.now(),
  cache = new Residency(reuse);
const planned = plan(input, folder, batch, cache);
const sender = q && new Sender(q, parentPort);
parentPort.postMessage({
  type: "open",
  planned,
  cloneBytes: 0,
  readyMs: performance.now() - start,
});
const tasks = [];
for (const group of Map.groupBy(planned.jobs, (j) => j.part).values()) {
  const work = analyzeGroup({
    folder,
    group,
    origin: input.origin,
    stamp: planned.stamp,
    code: planned.code,
    run: planned.meta.run,
    cache,
    sender,
  });
  tasks.push(...work);
  collect();
}
assert.equal(cache.hot, null);
assert.equal(tasks.length, planned.jobs.length);
if (sender) {
  sender.drain();
}
parentPort.postMessage({
  type: "done",
  tasks,
  cache: cache.stats,
  queue: sender?.stats,
  elapsed: performance.now() - start,
});
