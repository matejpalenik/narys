"use strict";
// Canonical JSON set ordering is JavaScript string ordering (UTF-16).
// UTF-8 bytes, locale-aware sorting and independent shard hashes are different.
const { assert, fs, I } = require("./baseline/env.cjs");
const { createHash } = require("node:crypto");
const {
  zstdCompressSync,
  zstdDecompressSync,
  constants,
} = require("node:zlib");
function* merge(streams) {
  const heap = [];
  function sink(j) {
    while (true) {
      let k = j * 2 + 1;
      if (k >= heap.length) return;
      if (k + 1 < heap.length && heap[k + 1].text < heap[k].text) k++;
      if (heap[k].text >= heap[j].text) return;
      const a = heap[j];
      heap[j] = heap[k];
      heap[k] = a;
      j = k;
    }
  }
  try {
    for (const cursor of streams) {
      const next = cursor.next();
      if (!next.done) heap.push({ cursor, text: next.value });
    }
    for (let i = (heap.length >> 1) - 1; i >= 0; i--) sink(i);
    while (heap.length) {
      yield heap[0].text;
      const a = heap[0],
        n = a.cursor.next();
      if (n.done) {
        const tail = heap.pop();
        if (heap.length) heap[0] = tail;
      } else a.text = n.value;
      sink(0);
    }
  } finally {
    for (const r of streams) r.return();
  }
}
function write(file, rows) {
  const fd = fs.openSync(file, "wx", 0o600);
  const h = createHash("sha256");
  let pending = "",
    bytes = 0,
    n = 0;
  function flush() {
    if (!pending) return;
    const block = zstdCompressSync(pending, {
      params: { [constants.ZSTD_c_compressionLevel]: 1 },
    });
    const len = Buffer.allocUnsafe(4);
    len.writeUInt32LE(block.length);
    for (const b of [len, block]) {
      assert.equal(fs.writeSync(fd, b), b.length);
      bytes += b.length;
      h.update(b);
    }
    pending = "";
  }
  try {
    for (const s of rows) {
      pending += s + "\n";
      n++;
      if (pending.length >= 65536) flush();
    }
    flush();
  } finally {
    fs.closeSync(fd);
  }
  return { file, bytes, n, hash: h.digest("hex") };
}
function* read(part) {
  const fd = fs.openSync(part.file, "r"),
    size = Buffer.allocUnsafe(4),
    h = createHash("sha256");
  let bytes = 0,
    n = 0;
  try {
    while (bytes < part.bytes) {
      assert.equal(fs.readSync(fd, size), 4);
      h.update(size);
      const len = size.readUInt32LE();
      assert(len > 0 && len <= 20 * 1024 * 1024);
      const b = Buffer.allocUnsafe(len);
      assert.equal(fs.readSync(fd, b), len);
      h.update(b);
      bytes += len + 4;
      const s = zstdDecompressSync(b, {
        maxOutputLength: 20 * 1024 * 1024,
      }).toString("utf8");
      assert(s.endsWith("\n"));
      const list = s.slice(0, -1).split("\n");
      n += list.length;
      yield* list;
    }
    assert.equal(bytes, part.bytes);
    assert.equal(fs.fstatSync(fd).size, bytes);
    assert.equal(n, part.n);
    assert.equal(h.digest("hex"), part.hash);
  } finally {
    fs.closeSync(fd);
  }
}
class Sorted {
  constructor(folder, key, limit = 16384 * 1024, width = 96) {
    this.base = folder + "/" + key + "-sort-";
    this.current = [];
    this.size = 0;
    this.length = 0;
    this.limit = limit;
    this.width = width;
    this.parts = [];
    this.next = 0;
    this.written = 0;
    this.sealed = false;
    assert(limit > 0 && width >= 2 && width <= 128);
  }
  push(value) {
    assert(!this.sealed);
    const v = I.serialize(value);
    if (v.length > 8 * 1024 * 1024)
      throw Error("atomic canonical value exceeds bound");
    this.size += v.length;
    this.length++;
    this.current.push(v);
    if (this.size >= this.limit) this.flush();
  }
  flush() {
    if (!this.current.length) return;
    this.current.sort();
    this.store(this.current);
    this.current = [];
    this.size = 0;
  }
  store(rows) {
    const part = write(this.base + this.next++, rows);
    this.parts.push(part);
    this.written += part.bytes;
  }
  seal() {
    this.flush();
    this.sealed = true;
    while (this.parts.length > this.width) {
      const old = this.parts.splice(0, this.width);
      this.store(merge(old.map(read)));
      for (const p of old) fs.unlinkSync(p.file);
    }
  }
  *rows() {
    this.seal();
    let n = 0,
      last;
    for (const value of merge(this.parts.map(read))) {
      assert(last === undefined || last <= value);
      n++;
      last = value;
      yield value;
    }
    assert.equal(n, this.length);
  }
}
function root(tree, domain = "") {
  const h = createHash("sha256");
  if (domain) h.update(domain);
  function stream(x) {
    if (x instanceof Sorted) {
      h.update("[");
      let first = true;
      for (const entry of x.rows()) {
        if (!first) h.update(",");
        first = false;
        h.update(entry);
      }
      h.update("]");
    } else if (x && typeof x === "object" && !Array.isArray(x)) {
      h.update("{");
      let first = true;
      for (const k of Object.keys(x).sort()) {
        if (!first) h.update(",");
        first = false;
        h.update(JSON.stringify(k) + ":");
        stream(x[k]);
      }
      h.update("}");
    } else h.update(I.serialize(x));
  }
  stream(tree);
  return h.digest("hex");
}
module.exports = { Sorted, root };
