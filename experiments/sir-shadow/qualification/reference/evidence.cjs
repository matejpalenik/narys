"use strict";
const assert = require("node:assert/strict");
const { hex } = require("./baseline/store.cjs");
const { at, vector } = require("./blocks.cjs");
const size = 32768;
// Concatenate only the union of retained intervals. Nested spans may name the
// same bytes. An omitted gap cannot be disclosed by requesting a larger span.
function evidence(db, part, source) {
  if (!part.spans.length) return null;
  const entries = part.spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const parts = [],
    loc = Array(part.members.length).fill(null);
  let high = 0,
    n = 0,
    logical = 0;
  for (const { i, start, end, digest } of entries) {
    assert(
      Number.isSafeInteger(start) &&
        Number.isSafeInteger(end) &&
        start >= 0 &&
        end >= start &&
        end <= source.length,
    );
    assert.equal(hex(source.subarray(start, end)), digest);
    assert.equal(loc[i], null);
    high = Math.max(high, start);
    loc[i] = [n - (high - start), end - start];
    logical += end - start;
    if (end > high) {
      parts.push(source.subarray(high, end));
      n += end - high;
      high = end;
    }
  }
  const pool = Buffer.concat(parts),
    blocks = [];
  for (let i = 0; i < pool.length; i += size)
    blocks.push(db.put("bytes", pool.subarray(i, i + size).toString("base64")));
  return {
    ranges: vector(db, "ranges", loc),
    blocks: vector(db, "chunks", blocks),
    logical,
    unique: n,
  };
}
function excerpt(db, desc, i) {
  const range = desc && at(db, "ranges", desc.ranges, i);
  if (!range) throw Error("absent excerpt");
  let [pos, count] = range;
  const out = Buffer.alloc(count);
  assert(pos >= 0 && count >= 0 && pos + count <= desc.unique);
  for (let j = 0; j < count;) {
    const key = at(db, "chunks", desc.blocks, Math.floor(pos / size));
    const page = Buffer.from(db.get("bytes", key), "base64");
    const used = page.copy(out, j, pos % size);
    assert(used > 0);
    j += used;
    pos += used;
  }
  return out;
}
module.exports = { evidence, excerpt };
