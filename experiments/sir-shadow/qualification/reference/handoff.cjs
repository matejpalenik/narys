"use strict";
const { assert } = require("./baseline/env.cjs");
const { open } = require("./reader.cjs");
const { all } = require("./blocks.cjs");
const { format, checksum, tag, capacity } = require("./tap.cjs");
// Producer order already exists as runs in the durable content. Translate
// global ordinals into (shard, slot) positions with one entry per run.
function offsets(view, kind, part) {
  const n = part.length;
  assert(Number.isSafeInteger(n) && n >= 0 && n < 2 ** 32);
  assert(
    part.data instanceof Uint32Array && part.data.length === 2 * capacity(n),
  );
  const order = view.m.order[kind],
    size = order[0];
  const starts = new Uint32Array(size),
    base = new Uint32Array(size),
    shards = [];
  const ends = new Map();
  let tally = 0;
  for (const [s, k] of all(view.db, "order", order)) {
    assert(
      /^[a-f0-9]{64}$/.test(s) &&
        Number.isSafeInteger(k) &&
        k > 0 &&
        tally + k <= n,
    );
    const start = ends.get(s) ?? 0;
    starts[shards.length] = tally;
    base[shards.length] = start;
    shards.push(s);
    ends.set(s, start + k);
    tally += k;
  }
  assert.equal(tally, n);
  assert.equal(shards.length, size);
  const data = part.data,
    len = data.length / 2;
  function* candidates(id) {
    const f = tag(id);
    let at = f % len;
    for (let i = 0; i < len; i++, at = (at + 1) % len) {
      const offset = data[2 * at + 1];
      if (!offset) return;
      if (data[2 * at] !== f) continue;
      if (offset > n) throw Error("ordinal outside captured domain");
      let a = 0,
        b = starts.length;
      while (a + 1 < b) {
        const j = Math.floor((a + b) / 2);
        if (starts[j] < offset) a = j;
        else b = j;
      }
      yield [shards[a], base[a] + offset - 1 - starts[a]];
    }
    throw Error("unterminated compatibility probe");
  }
  return {
    candidates,
    runCount: size,
    offsetBytes: starts.byteLength + base.byteLength,
  };
}
function accept(source, pin, received) {
  const t = performance.now();
  // Own the received storage. A failed transfer must be discarded.
  const buffers = [
    received.records.data.buffer,
    received.relations.data.buffer,
  ];
  const x = structuredClone(received, { transfer: buffers });
  assert.equal(x.format, format);
  assert.equal(x.snapshotId, pin.snapshotId);
  assert.equal(x.checksum, checksum(x));
  const types = {};
  const fail = () => {
    throw Error("index binding must not reconstruct IDs");
  };
  const view = open(source, pin.index, {
    pointOnly: true,
    onRecord: fail,
    onIdentity: fail,
    onFetch(k) {
      if (
        !["manifest", "compact-persistent-v1", "order", "order/index"].includes(
          k,
        )
      )
        throw Error("full data pass prohibited");
      types[k] = (types[k] ?? 0) + 1;
    },
  });
  try {
    assert.equal(
      view.grant.mapChecksum,
      x.checksum,
      "map does not match signed membership",
    );
    assert.equal(view.grant.root, pin.root);
    assert.equal(view.root, pin.content);
    assert.equal(view.snapshotId, x.snapshotId);
    assert.deepEqual(view.origin, {
      revision: x.revision,
      repository: x.repository,
    });
    const records = offsets(view, "members", x.records),
      links = offsets(view, "relations", x.relations);
    const binding = [pin.root, pin.snapshotId, pin.content, pin.index];
    const stats = {
      ms: performance.now() - t,
      types,
      compressed: view.db.byteReads,
      reads: view.db.reads,
      runs: records.runCount + links.runCount,
      tableBytes: x.records.data.byteLength + x.relations.data.byteLength,
      offsetBytes: records.offsetBytes + links.offsetBytes,
      records: x.records.length,
      relations: x.relations.length,
      checksum: x.checksum,
    };
    return {
      stats,
      bind(p) {
        assert.deepEqual([p.root, p.snapshotId, p.content, p.index], binding);
        return (assoc, id) => (assoc ? links : records).candidates(id);
      },
    };
  } finally {
    view.db.close();
  }
}
module.exports = { accept, offsets };
