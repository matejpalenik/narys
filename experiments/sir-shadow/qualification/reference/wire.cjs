"use strict";
// One writer and one reader. A slot remains occupied until all of its
// SQLite effects have returned and its bytes are no longer referenced.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const categories = new Set([
  "token",
  "records",
  "associations",
  "module",
  "coverage",
  "contexts",
]);
function makeQueue(slots = 4, size = 128 * 1024) {
  assert(Number.isSafeInteger(slots) && slots >= 1 && slots <= 64);
  assert(Number.isSafeInteger(size) && size > 0 && size <= 1024 * 1024);
  return {
    slots,
    size,
    state: new Int32Array(new SharedArrayBuffer(8)),
    bytes: new Uint8Array(new SharedArrayBuffer(slots * size)),
  };
}
function cancel(q) {
  Atomics.store(q.state, 0, -1);
  Atomics.notify(q.state, 0);
}
class Sender {
  constructor(q, port) {
    this.q = q;
    this.port = port;
    this.seq = 0;
    this.stats = {
      maxPending: 0,
      frames: 0,
      waits: 0,
      waitMs: 0,
      drainMs: 0,
      bytes: 0,
      capacityBytes: q.bytes.byteLength,
    };
  }
  acquire(drain = false) {
    const { slots, state } = this.q;
    for (;;) {
      const n = Atomics.load(state, 0);
      if (n < 0) throw Error("stream cancelled");
      if (drain && n === 0) return;
      if (!drain && n < slots) {
        if (Atomics.compareExchange(state, 0, n, n + 1) !== n) continue;
        this.stats.maxPending = Math.max(this.stats.maxPending, n + 1);
        return this.seq++;
      }
      const started = performance.now();
      if (!drain) {
        Atomics.add(state, 1, 1);
        Atomics.notify(state, 1);
      }
      const wait = Atomics.wait(state, 0, n, 60000);
      if (wait === "timed-out") throw Error("writer stalled");
      if (wait === "ok") {
        const dt = performance.now() - started;
        if (drain) this.stats.drainMs += dt;
        else {
          this.stats.waits++;
          this.stats.waitMs += dt;
        }
      }
    }
  }
  data(index, buf) {
    const q = this.q;
    for (let p = 0; p < buf.length; p += q.size) {
      const seq = this.acquire(),
        b = buf.subarray(p, p + q.size);
      q.bytes.set(b, (seq % q.slots) * q.size);
      this.port.postMessage({ type: "frame", seq, index, size: b.length });
      this.stats.frames++;
      this.stats.bytes += b.length;
    }
  }
  seal(receipt) {
    this.port.postMessage({
      type: "seal",
      seq: this.acquire(),
      index: receipt.index,
      receipt,
    });
  }
  drain() {
    this.acquire(true);
  }
}
class Receiver {
  constructor(q, plan, ledger) {
    this.q = q;
    this.plan = plan;
    this.ledger = ledger;
    this.tasks = [];
    this.seq = 0;
    this.current = null;
    this.frames = 0;
  }
  accept(m) {
    const { q, plan, ledger } = this,
      job = plan.jobs[this.tasks.length];
    assert(
      job && m.index === job.index && m.seq === this.seq,
      "wrong task or sequence",
    );
    assert(Atomics.load(q.state, 0) > 0, "unreserved slot");
    if (!this.current) {
      this.current = {
        decoder: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }),
        text: "",
        hash: createHash("sha256").update(job.task).update(plan.stamp),
        bytes: 0,
        events: 0,
      };
      ledger.start(7, job.index);
    }
    const a = this.current;
    if (m.type === "frame") {
      assert(
        Number.isSafeInteger(m.size) && m.size > 0 && m.size <= q.size,
        "invalid length",
      );
      const p = (this.seq % q.slots) * q.size;
      const b = q.bytes.subarray(p, p + m.size);
      a.hash.update(b);
      a.bytes += b.length;
      a.text += a.decoder.decode(b, { stream: true });
      let offset = 0,
        end;
      while ((end = a.text.indexOf("\n", offset)) !== -1) {
        const event = JSON.parse(a.text.slice(offset, end));
        offset = end + 1;
        assert(
          Array.isArray(event) &&
            event.length === 2 &&
            categories.has(event[0]),
        );
        ledger.emit(event[0], event[1]);
        a.events++;
      }
      a.text = a.text.slice(offset);
      assert(a.text.length <= 8 * 1024 * 1024);
      this.frames++;
    } else {
      assert.equal(m.type, "seal");
      const r = m.receipt;
      assert(
        r.task === job.task &&
          r.part === job.part &&
          r.index === job.index &&
          r.count === job.bodies &&
          r.stamp === plan.stamp,
        "stale receipt",
      );
      assert.equal(a.text + a.decoder.decode(), "", "truncated output");
      assert.equal(r.bytes, a.bytes);
      assert.equal(r.events, a.events);
      assert.equal(a.hash.digest("hex"), r.digest, "stream checksum mismatch");
      this.tasks.push(r);
      this.current = null;
    }
    this.seq++;
    assert(Atomics.sub(q.state, 0, 1) > 0);
    Atomics.notify(q.state, 0);
  }
  finish() {
    assert.equal(this.current, null, "unsealed task");
    assert.equal(
      this.tasks.length,
      this.plan.jobs.length,
      "incomplete partition roster",
    );
    assert.equal(Atomics.load(this.q.state, 0), 0);
    return this.tasks;
  }
}
module.exports = { makeQueue, Sender, Receiver, cancel };
