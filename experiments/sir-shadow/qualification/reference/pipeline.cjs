"use strict";
const { Worker } = require("node:worker_threads");
const { combined } = require("./ledger.cjs");

const { Receiver, makeQueue, cancel } = require("./wire.cjs");
const { fs, path, assert, hash } = require("./baseline/env.cjs");
async function pipeline(
  input,
  folder,
  { batch, reuse = true, slots = 4, size = 131072, writer },
  mark,
) {
  const q = makeQueue(slots, size);
  const w = new Worker(path.join(__dirname, "analyzer.cjs"), {
    workerData: { folder, input, batch, q, reuse },
    execArgv: [
      "--import",
      path.resolve("apps/worker/node_modules/tsx/dist/loader.mjs"),
    ],
  });
  let planned,
    ledger,
    sink,
    final,
    failed,
    readyMs,
    cloneBytes,
    writerMs = 0;
  function onMessage(m) {
    if (failed) return;
    try {
      assert(!final, "late message");
      if (m.type === "open") {
        assert(!planned);
        ({ planned, cloneBytes, readyMs } = m);
        assert.equal(
          planned.stamp,
          hash(
            JSON.stringify([
              planned.meta.run,
              input.origin,
              planned.code,
              planned.jobs,
            ]),
          ),
        );
        mark("plan");
        if (q) {
          ledger = writer;
          ledger.prefix(planned);
          mark("prefix");
          sink = new Receiver(q, planned, ledger);
        }
      } else if (m.type === "done") {
        assert(planned);
        final = m;
      } else {
        assert(sink, "unexpected stream");
        const start = performance.now();
        sink.accept(m);
        writerMs += performance.now() - start;
      }
    } catch (e) {
      failed = e;
      if (q) cancel(q);
      void w.terminate();
    }
  }
  try {
    const status = await new Promise((resolve) => {
      w.on("message", onMessage);
      w.once("error", (e) => {
        failed ??= e;
      });
      w.once("exit", resolve);
    });
    if (failed) throw failed;
    assert(status === 0 && planned && final, "incomplete analysis");
    const { tasks, cache, queue, elapsed } = final;
    if (sink) {
      const rows = sink.finish();
      assert.equal(queue.frames, sink.frames);
      assert.equal(rows.length, tasks.length);
      assert.equal(
        queue.bytes,
        rows.reduce((n, r) => n + r.bytes, 0),
      );
      for (const [i, r] of rows.entries())
        for (const k of Object.keys(r)) assert.equal(r[k], tasks[i][k]);
    }
    mark("frames");
    ledger.suffix();
    const duplicates = ledger.duplicates;
    planned.meta = combined(planned.meta, ledger.names);
    mark("suffix");
    return {
      planned,
      tasks,
      duplicates,
      cache,
      queue,
      cloneBytes,
      writerMs,
      readyMs,
      elapsed,
    };
  } finally {
    ledger?.plan?.close();
  }
}
module.exports = { pipeline };
