"use strict";
// Optional compatibility for a bare, opaque public ID (no navigation context).
// Built outside the serving budget. No durable per-revision output. Never
// silently count an unprepared or incomplete reverse map as a negative lookup.
const { I, assert } = require("./baseline/env.cjs");
const { open } = require("./reader.cjs");
const { all } = require("./blocks.cjs");
const { address, resolve } = require("./addresses.cjs");
const fail = () => {
  throw Error("compatibility cannot restore records");
};
function table(files, kind) {
  const starts = new Uint32Array(files.length + 1);
  let length = 0;
  for (const [j, [, d]] of files.entries()) {
    length += d[kind][0];
    if (length >= 2 ** 32) throw Error("ordinal capacity");
    starts[j + 1] = length;
  }
  const cap = 1 + Math.ceil(length / 0.75);
  const slot = new Uint32Array(cap),
    filter = new Uint32Array(cap);
  let count = 0;
  const fingerprint = (id) => parseInt(id.slice(-64, -56), 16);
  function add(id) {
    if (count >= length) throw Error("excess entries");
    const f = fingerprint(id);
    let at = f % cap;
    while (slot[at]) at = (at + 1) % cap;
    filter[at] = f;
    slot[at] = ++count;
  }
  function* candidates(id) {
    assert.equal(count, length);
    const f = fingerprint(id);
    for (let i = f % cap; slot[i]; i = (i + 1) % cap) {
      if (filter[i] !== f) continue;
      const ordinal = slot[i] - 1;
      let a = 0,
        b = files.length;
      while (a + 1 < b) {
        const j = Math.floor((a + b) / 2);
        if (starts[j] <= ordinal) a = j;
        else b = j;
      }
      yield [files[a][0], ordinal - starts[a]];
    }
  }
  return {
    add,
    candidates,
    length,
    check() {
      assert.equal(count, length);
    },
    bytes: slot.byteLength + filter.byteLength + starts.byteLength,
  };
}
function prepare(source, pin) {
  const t = performance.now(),
    v = open(source, pin.index, { maxMemo: 32768, onRecord: fail });
  try {
    assert.equal(pin.snapshotId, v.snapshotId);
    assert.equal(pin.content, v.root);
    const files = [...v.files()],
      records = table(files, "members"),
      relations = table(files, "relations");
    for (const [s, d] of files) {
      let i = 0;
      for (const row of all(v.db, "members", d.members))
        records.add(v.decode.fromPage(address(s, i++), row));
      const ref = (x) => v.decode.publicId(resolve(s, x));
      for (const [a] of all(v.db, "relations", d.relations))
        relations.add(
          I.associationId(a.kind, ref(a.sourceId), ref(a.targetId)),
        );
    }
    records.check();
    relations.check();
    // Discard all source descriptors. Only the shard addresses and typed
    // arrays are kept for the lifetime of this authorized snapshot handle.
    for (const row of files) row[1] = null;
    const binding = [pin.root, pin.snapshotId, pin.content, pin.index];
    return {
      stats: {
        ms: performance.now() - t,
        peakKiB: process.resourceUsage().maxRSS,
        tableBytes: records.bytes + relations.bytes,
        shards: files.length,
        compressed: v.db.byteReads,
        records: records.length,
        relations: relations.length,
      },
      bind(p) {
        assert.deepEqual([p.root, p.snapshotId, p.content, p.index], binding);
        return (assoc, id) => (assoc ? relations : records).candidates(id);
      },
    };
  } finally {
    v.decode.clear();
    v.db.cache.clear();
    v.db.close();
  }
}
module.exports = { prepare };
