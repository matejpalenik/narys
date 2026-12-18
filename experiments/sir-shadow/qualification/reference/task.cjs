"use strict";

const { createHash } = require("node:crypto");
const { deserialize } = require("node:v8");
const { I, fs, assert, hash } = require("./baseline/env.cjs");
const { dbOpen, storeFor, readonly, receipt } = require("./ledger.cjs");
const { restore } = require("./planner.cjs");
const { producer } = require("./bridge.cjs");
function analyzeGroup({
  folder,
  group,
  stamp,
  origin,
  run,
  code,
  cache,
  sender,
}) {
  const job = group[0];
  const file = folder + "/job-" + job.part,
    raw = fs.readFileSync(file),
    desc = deserialize(raw);
  assert.equal(
    receipt(run, origin, code, job.part, desc.owned, hash(raw)),
    job.key,
  );
  for (const [i, t] of group.entries()) {
    assert(t.part === job.part && t.key === job.key);
    assert.equal(
      hash(JSON.stringify([t.key, t.index, t.start, t.stop])),
      t.task,
    );
    assert(t.start >= 0 && t.stop <= desc.slots.length && t.stop >= t.start);
    if (i) assert.equal(group[i - 1].stop, t.start);
  }
  const db = dbOpen(folder + "/stage.db", true);
  assert.equal(
    db.prepare("SELECT binding FROM scope WHERE id='scope'").get().binding,
    stamp,
  );
  const dir = db.prepare("SELECT file,digest FROM input ORDER BY file");
  const digests = new Map();
  for (const { file, digest } of dir.iterate()) digests.set(file, digest);
  const get = db.prepare("SELECT source FROM input WHERE file=?");
  let inputBytes = 0,
    sourceReads = 0;
  const files = {
    keys: () => digests.keys(),
    has: (f) => digests.has(f),
    get(f) {
      if (!digests.has(f)) return;
      const data = get.get(f).source;
      assert.equal(hash(data), digests.get(f));
      inputBytes += Buffer.byteLength(data);
      sourceReads++;
      return data;
    },
  };
  const bind = db.prepare("SELECT value FROM binding WHERE id=?");
  const implementations = {
    get(id) {
      const v = bind.get(id);
      return v ? new Map(JSON.parse(v.value)) : undefined;
    },
  };

  const { SirControlFlow } = require("./baseline/env.cjs").worker(
    "@narys/semantic-model/domain/sir-control-flow",
  );
  class Partition {
    constructor(t) {
      this.job = t;
      this.target = folder + "/part-" + t.index;
      if (!sender) this.fd = fs.openSync(this.target + ".tmp", "wx", 0o600);
      this.digest = createHash("sha256").update(t.task).update(stamp);
      this.bytes = 0;
      this.events = 0;
      this.pending = "";
      this.maxEvent = 0;
      this.count = 0;
      this.largestBody = 0;
    }
    flush() {
      if (!this.pending) return;
      const b = Buffer.from(this.pending);
      this.digest.update(b);
      this.bytes += b.length;
      if (sender) sender.data(this.job.index, b);
      else assert.equal(fs.writeSync(this.fd, b), b.length);
      this.pending = "";
    }
    emit(k, v) {
      const line = JSON.stringify([k, v]) + "\n";
      this.maxEvent = Math.max(this.maxEvent, Buffer.byteLength(line));
      if (this.maxEvent > 8 * 1024 * 1024) throw Error("oversize atomic event");
      this.events++;
      this.pending += line;
      if (this.pending.length >= 131072) this.flush();
    }
    finish() {
      this.flush();
      if (this.fd != null) {
        fs.closeSync(this.fd);
        this.fd = null;
      }
      assert.equal(this.count, this.job.bodies);
      if (!sender) fs.renameSync(this.target + ".tmp", this.target);
      const { task, index, part } = this.job;
      const result = {
        task,
        index,
        stamp,
        part,
        bytes: this.bytes,
        events: this.events,
        largestBody: this.largestBody,
        maxEvent: this.maxEvent,
        count: this.count,
        digest: this.digest.digest("hex"),
      };
      sender?.seal(result);
      return result;
    }
  }
  const results = [];
  let current,
    visited = 0,
    local;
  const sink = {
    find: readonly(db),
    emit(k, v) {
      if (!current) return;
      if (local && k === "records") {
        if (local.size >= 65536) throw Error("owner workspace overflow");
        local.set(v.id, v);
      }
      current.emit(k, v);
    },
  };
  const Store = storeFor(sink);
  const knowledge = new Store(origin, run);
  const { compiler, code: currentCode } = producer(Store, () => {
    throw Error("partition cannot extract the repository");
  });
  assert.equal(code, currentCode);
  const rebind = (program, declarations) => {
    assert.deepEqual(
      program.getSourceFiles().map((s) => s.fileName),
      desc.closure,
    );
    return restore({ program, declarations }, desc);
  };
  rebind.program = cache.take(job.part, job.key, run, origin, code);
  if (rebind.program) cache.stats.bodySlots += desc.slots.length;
  rebind.materialize = (source, sha, body, checker, establish, create) => {
    const slot = desc.slots[visited],
      ordinal = visited++;
    assert.equal(
      digests.get(compiler.constructor.repositoryPath(source.fileName)),
      sha,
    );
    assert(
      source.fileName === slot[0] &&
        body.pos === slot[1] &&
        body.end === slot[2] &&
        body.kind === slot[3],
    );
    if (ordinal < job.start || ordinal >= group.at(-1).stop) return;
    if (!current) current = new Partition(group[results.length]);
    const before = current.events,
      owner = slot[4],
      declaration = sink.find(owner);
    assert.equal(declaration?.kind, "Callable");
    local = new Map([[owner, declaration]]);
    create().analyze(body);
    new SirControlFlow(local).verify();
    local = undefined;
    current.largestBody = Math.max(
      current.largestBody,
      current.events - before,
    );
    current.count++;
    if (ordinal + 1 === current.job.stop) {
      results.push(current.finish());
      current = undefined;
    }
  };
  // SQL ownership belongs to the first slice. Every independently scheduled
  // worker still computes its accessor prerequisites on the complete project.
  if (job.start === 0) current = new Partition(job);
  const start = performance.now();
  const original = I.sha256;
  I.sha256 = function (content) {
    const h = original.call(this, content);
    if (
      current &&
      typeof content === "string" &&
      content.startsWith('["urn:narys:sir:record:') &&
      content.length < 1024
    ) {
      const t = JSON.parse(content);
      if (
        t.length === 5 &&
        typeof t[3] === "string" &&
        t[3].startsWith("urn:narys:sir:record:") &&
        (t[4] === null || /^[a-f0-9]{64}$/.test(t[4]))
      )
        current.emit("token", [h, t]);
    }
    return h;
  };
  try {
    compiler.analyzePartition(
      {
        ...desc,
        files,
        input: { origin },
        digests,
        knowledge,
        implementations,
      },
      rebind,
    );
    assert.equal(visited, desc.slots.length, "unexpected unpartitioned body");
    if (current) {
      results.push(current.finish());
      current = undefined;
    }
    assert.equal(results.length, group.length);
  } finally {
    I.sha256 = original;
    if (current?.fd != null) fs.closeSync(current.fd);
    db.close();
  }
  Object.assign(results[0], {
    sourceReads,
    inputBytes,
    heap: process.memoryUsage().heapUsed,
    analyzeMs: performance.now() - start,
  });
  return results;
}
module.exports = { analyzeGroup };
