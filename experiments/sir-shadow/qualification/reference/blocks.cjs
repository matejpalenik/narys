"use strict";
const { hash } = require("node:crypto");
const {
  zstdCompressSync,
  zstdDecompressSync,
  constants,
} = require("node:zlib");
const assert = require("node:assert/strict");
const { Store, hex } = require("./baseline/store.cjs");
const tag = "sir-shadow/compact/2/";
const maxBlock = 32 * 1024 * 1024;
// All directories, data, and indexes share the same content-addressed table.
// The digest covers the type and uncompressed bytes. A small reader cache
// is bounded by the size of serialized values. It never spans bindings.
class Blocks extends Store {
  cache = new Map();
  weight = 0;
  decoded = 0;
  byteReads = 0;
  put(type, value) {
    const b = Buffer.from(JSON.stringify([tag + type, value]));
    if (b.length > maxBlock) throw Error("oversize block");
    const key = hash("sha256", b, "buffer");
    const c = (this.counts[type] ??= {
      checked: 0,
      added: 0,
      bytes: 0,
      plain: 0,
    });
    c.checked++;
    // Never recompress a page already in this trust domain. Check its bytes.
    const existing = this.lookup.get(key);
    if (existing) {
      if (
        !b.equals(zstdDecompressSync(existing.v, { maxOutputLength: maxBlock }))
      )
        throw Error("existing block damaged");
      return key.toString("hex");
    }
    const v = zstdCompressSync(b, {
      params: { [constants.ZSTD_c_compressionLevel]: 3 },
    });
    if (this.insert.run(key, v).changes) {
      c.added++;
      c.bytes += v.length + 32;
      c.plain += b.length;
    }
    return key.toString("hex");
  }
  get(type, digest) {
    const hit = this.cache.get(digest);
    if (hit) {
      if (hit.type !== type) throw Error("wrong block type");
      return hit.value;
    }
    assert.match(digest, /^[0-9a-f]{64}$/);
    this.reads++;
    const row = this.lookup.get(Buffer.from(digest, "hex"));
    if (!row) throw Error("missing " + type);
    this.byteReads += row.v.byteLength;
    const b = zstdDecompressSync(row.v, { maxOutputLength: maxBlock });
    if (hex(b) !== digest) throw Error("damaged " + type);
    const [key, value] = JSON.parse(b);
    if (key !== tag + type) throw Error("wrong block type");
    this.onFetch?.(type, b.length, value);
    this.decoded += b.length;
    this.weight += b.length;
    this.cache.set(digest, { type, value, length: b.length });
    while (this.weight > 16 * 1024 * 1024 || this.cache.size > 2048) {
      const first = this.cache.keys().next().value;
      this.weight -= this.cache.get(first).length;
      this.cache.delete(first);
    }
    return value;
  }
}
const width = 128;
function vector(db, kind, values, convert = (v) => v) {
  const n = values.length;
  if (!n) return [0, 0, null];
  let layer = [];
  for (let i = 0; i < n; i += width)
    layer.push(db.put(kind, values.slice(i, i + width).map(convert)));
  let height = 0;
  while (layer.length > 1) {
    const next = [];
    for (let j = 0; j < layer.length; j += width)
      next.push(db.put(kind + "/index", layer.slice(j, j + width)));
    layer = next;
    height++;
  }
  return [n, height, layer[0]];
}
function at(db, kind, [n, h, digest], i) {
  if (!Number.isSafeInteger(i) || i < 0 || i >= n) throw Error("absent slot");
  while (h > 0) {
    digest = db.get(kind + "/index", digest)[
      Math.floor(i / width ** h) % width
    ];
    h--;
  }
  const page = db.get(kind, digest);
  assert.equal(page.length, Math.min(width, n - i + (i % width)));
  return page[i % width];
}
function* all(db, kind, desc) {
  const [length, height, root] = desc;
  function* visit(d, h, n) {
    if (!h) {
      const rows = db.get(kind, d);
      assert.equal(rows.length, n);
      yield* rows;
      return;
    }
    const size = width ** h,
      pages = db.get(kind + "/index", d);
    assert.equal(pages.length, Math.ceil(n / size));
    for (const k of pages) {
      yield* visit(k, h - 1, Math.min(n, size));
      n -= size;
    }
  }
  if (length) yield* visit(root, height, length);
  else assert.deepEqual(desc, [0, 0, null]);
}
function list(db, kind, items) {
  return items.length <= width ? items : { pages: vector(db, kind, items) };
}
function* scan(db, kind, items) {
  if (Array.isArray(items)) yield* items;
  else yield* all(db, kind, items.pages);
}
module.exports = { Blocks, vector, at, all, list, scan, width };
