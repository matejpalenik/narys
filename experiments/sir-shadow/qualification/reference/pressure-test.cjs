"use strict";
const assert = require("node:assert/strict");
const {
  Worker,
  parentPort,
  workerData,
  isMainThread,
} = require("node:worker_threads");
const { createHash } = require("node:crypto");
const { makeQueue, Sender, Receiver, cancel } = require("./wire.cjs");
const stamp = "scope-1",
  job = { index: 0, task: "abc", part: 0, bodies: 1 },
  plan = { stamp, jobs: [job] };
const payload = Buffer.from(
  JSON.stringify([
    "records",
    { id: "node", text: "é🌲\u{10000}".repeat(120) },
  ]) + "\n",
);
const seal = {
  ...job,
  count: 1,
  events: 1,
  bytes: payload.length,
  stamp,
  digest: createHash("sha256")
    .update(job.task)
    .update(stamp)
    .update(payload)
    .digest("hex"),
};
if (!isMainThread) {
  const sender = new Sender(workerData, parentPort);
  try {
    sender.data(0, payload);
    sender.seal(seal);
    sender.drain();
    parentPort.postMessage({ done: sender.stats });
  } catch (e) {
    parentPort.postMessage({ failed: e.message });
  }
} else {
  async function live(abort) {
    const q = makeQueue(2, 31),
      out = [],
      w = new Worker(__filename, { workerData: q });
    const sink = new Receiver(q, plan, {
      start() {},
      emit(k, v) {
        out.push([k, v]);
      },
    });
    let last,
      seen = false;
    await new Promise((resolve, reject) => {
      w.on("error", reject);
      w.on("message", (m) => {
        if (m.done || m.failed) {
          last = m;
          return;
        }
        if (!seen) {
          // Keep the first slot outstanding until the producer is demonstrably blocked.
          const until = performance.now() + 2000;
          while (Atomics.load(q.state, 1) === 0 && performance.now() < until)
            Atomics.wait(q.state, 1, 0, 10);
          assert.equal(Atomics.load(q.state, 0), 2);
          assert(Atomics.load(q.state, 1) > 0);
          seen = true;
          if (abort) cancel(q);
        }
        if (!abort) sink.accept(m);
      });
      w.on("exit", (s) => (s ? reject(Error(String(s))) : resolve()));
    });
    assert(seen);
    if (abort) {
      assert.match(last.failed, /cancel/);
      assert.throws(() => sink.finish());
      return;
    }
    assert.equal(last.done.maxPending, 2);
    assert(last.done.waits > 0);
    assert.deepEqual(out, [JSON.parse(payload.toString())]);
    assert.equal(sink.finish().length, 1);
    return {
      capacity: q.bytes.byteLength,
      bytes: payload.length,
      frames: last.done.frames,
      maxPending: last.done.maxPending,
    };
  }
  function negative() {
    const rejected = [];
    for (const name of [
      "bad ordinal",
      "wrong partition",
      "wrong stamp",
      "dropped receipt",
      "wrong length",
      "mutated chunk",
      "duplicated frame",
      "oversize",
      "different task",
      "failed insert",
    ]) {
      const q = makeQueue(4, 2048),
        messages = [];
      const sender = new Sender(q, { postMessage: (m) => messages.push(m) });
      const sink = new Receiver(q, plan, {
        start() {},
        emit() {
          if (name === "failed insert") throw Error("write failed");
        },
      });
      sender.data(0, payload);
      sender.seal({ ...seal });
      if (name === "bad ordinal") messages[0].seq++;
      if (name === "wrong partition") messages[0].index++;
      if (name === "wrong stamp") messages[1].receipt.stamp = "stale";
      if (name === "dropped receipt") messages.pop();
      if (name === "wrong length") messages[1].receipt.bytes++;
      if (name === "mutated chunk") q.bytes[payload.indexOf("node")] = 0x42;
      if (name === "duplicated frame") messages.splice(1, 0, messages[0]);
      if (name === "oversize") messages[0].size = 2049;
      if (name === "different task") messages[1].receipt.task = "other";
      assert.throws(
        () => {
          for (const m of messages) sink.accept(m);
          sink.finish();
        },
        undefined,
        name,
      );
      rejected.push(name);
    }
    return rejected;
  }
  (async () => {
    const pressure = await live(false);
    await live(true);
    console.log(
      JSON.stringify(
        { pressure, cancelled: true, rejected: negative() },
        null,
        2,
      ),
    );
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
