"use strict";
// Single writer. One isolated directory per trust domain. Diagnostic counters stay in memory.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { hash } = require("node:crypto");
const { deflateRawSync, inflateRawSync } = require("node:zlib");
const hex = (s) => hash("sha256", s, "hex");
const tag = "sir-prototype/v1/";
const width = 512;
const encode = (type, value) =>
  Buffer.from(JSON.stringify([tag + type, value]));
const file = (dir) => dir + "/blocks.sqlite";
const ledger = (dir) => dir + "/bindings.bin";
function footprint(dir) {
  let size = 0,
    allocated = 0,
    files = 0;
  for (const f of fs.readdirSync(dir)) {
    const stat = fs.statSync(dir + "/" + f);
    assert(stat.isFile());
    size += stat.size;
    allocated += stat.blocks * 512;
    files++;
  }
  return { size, allocated, files };
}
class Store {
  counts = {};
  reads = 0;
  constructor(dir, write = false) {
    this.dir = dir;
    this.db = new DatabaseSync(file(dir), { readOnly: !write });
    if (write) {
      this.db.exec(
        "PRAGMA page_size=16384; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS blocks(k BLOB PRIMARY KEY,v BLOB NOT NULL) WITHOUT ROWID;",
      );
      this.insert = this.db.prepare(
        "INSERT INTO blocks(k,v) VALUES(?,?) ON CONFLICT(k) DO NOTHING",
      );
    }
    this.db.exec("PRAGMA cache_size=-16384; PRAGMA mmap_size=0;");
    this.lookup = this.db.prepare("SELECT v FROM blocks WHERE k=?");
  }
  begin() {
    this.db.exec("BEGIN IMMEDIATE");
  }
  commit() {
    this.db.exec("COMMIT");
  }
  close() {
    this.db.close();
  }
  put(type, value, page = false) {
    const b = encode(type, value),
      k = hash("sha256", b, "buffer");
    const stats = (this.counts[type] ??= { checked: 0, added: 0, bytes: 0 });
    stats.checked++;
    const payload = page ? deflateRawSync(b, { level: 1 }) : b;
    if (this.insert.run(k, payload).changes) {
      stats.added++;
      stats.bytes += payload.length + 32;
    }
    // Equality of an existing block is established by its digest at read/verification.
    return k.toString("hex");
  }
  get(type, digest, page = false) {
    assert.match(digest, /^[0-9a-f]{64}$/);
    this.reads++;
    const row = this.lookup.get(Buffer.from(digest, "hex"));
    if (!row) throw Error("missing " + type);
    const b = page ? inflateRawSync(row.v) : Buffer.from(row.v);
    if (hex(b) !== digest) throw Error("damaged " + type);
    const [key, value] = JSON.parse(b);
    if (key !== tag + type) throw Error("wrong block type");
    return value;
  }
}
// Persistent radix directories. A path hint clusters keys by source, with the full
// stable identity hash following it. No page numbering or revision joins.
const limit = 96;
class Tree {
  constructor(store, name) {
    this.store = store;
    this.name = "tree/" + name;
  }
  put(node) {
    return this.store.put(this.name, node, true);
  }
  get(id) {
    return this.store.get(this.name, id, true);
  }
  build(rows, depth = 0) {
    if (rows.length <= limit) {
      rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      for (let i = 1; i < rows.length; i++)
        if (rows[i][0] === rows[i - 1][0]) throw Error("duplicate key");
      return this.put([0, rows]);
    }
    const children = {};
    for (const entry of rows) {
      const nibble = entry[0][depth];
      if (!nibble) throw Error("duplicate key");
      (children[nibble] ??= []).push(entry);
    }
    return this.branch(
      Object.keys(children)
        .sort()
        .map((k) => [k, this.build(children[k], depth + 1)]),
    );
  }
  branch(entries) {
    return this.put([1, entries]);
  }
  *all(root) {
    const [kind, pairs] = this.get(root);
    if (kind === 0) {
      yield* pairs;
      return;
    }
    assert.equal(kind, 1);
    for (const [, child] of pairs) yield* this.all(child);
  }
  find(root, key) {
    let depth = 0;
    for (;;) {
      const [kind, pairs] = this.get(root);
      if (!kind) return pairs.find(([k]) => k === key)?.[1];
      const nibble = key[depth++];
      const node = pairs.find(([k]) => k === nibble);
      if (!node) return;
      root = node[1];
    }
  }
  // Can also patch a known key without re-enumerating the tree. Null deletes.
  patch(root, key, value, depth = 0) {
    const [kind, rows] = this.get(root);
    if (!kind) {
      const next = rows.filter(([k]) => k !== key);
      if (value !== null) next.push([key, value]);
      return this.build(next, depth);
    }
    const d = key[depth],
      m = new Map(rows);
    if (!m.has(d) && value === null) return root;
    const node = m.has(d)
      ? this.patch(m.get(d), key, value, depth + 1)
      : this.build([[key, value]], depth + 1);
    const [type, children] = this.get(node);
    if (!type && !children.length) m.delete(d);
    else m.set(d, node);
    const sorted = [...m.keys()].sort().map((k) => [k, m.get(k)]);
    if (value === null) {
      const merged = [];
      for (const [, child] of sorted) {
        const [t, p] = this.get(child);
        if (t || merged.length + p.length > limit) return this.branch(sorted);
        merged.push(...p);
      }
      return this.build(merged, depth);
    }
    return this.branch(sorted);
  }
}
// Receipts are the only revision-bound data. Limit also applies to the run descriptor.
// A checksum detects accidental damage. Authorization and admission require external policy.
function pack(binding) {
  const data = Buffer.from(JSON.stringify(binding));
  if (data.length > width - 36) throw Error("unbounded receipt");
  const b = Buffer.alloc(width);
  b.writeUInt32BE(data.length);
  data.copy(b, 4);
  hash("sha256", b.subarray(0, width - 32), "buffer").copy(b, width - 32);
  return b;
}
function append(dir, binding) {
  const b = pack(binding);
  const fd = fs.openSync(ledger(dir), "a", 0o600);
  try {
    assert.equal(fs.fstatSync(fd).size % width, 0);
    assert.equal(fs.writeSync(fd, b), width);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function read(dir, index) {
  assert(Number.isSafeInteger(index) && index >= 0);
  const b = Buffer.alloc(width),
    fd = fs.openSync(ledger(dir), "r");
  try {
    assert.equal(fs.readSync(fd, b, 0, width, width * index), width);
  } finally {
    fs.closeSync(fd);
  }
  if (
    !hash("sha256", b.subarray(0, width - 32), "buffer").equals(
      b.subarray(width - 32),
    )
  )
    throw Error("damaged receipt");
  const v = JSON.parse(b.subarray(4, 4 + b.readUInt32BE(0)));
  assert(b.equals(pack(v)));
  return v;
}
module.exports = {
  encode,
  limit,
  Tree,
  Store,
  footprint,
  append,
  pack,
  read,
  hex,
  width,
};
