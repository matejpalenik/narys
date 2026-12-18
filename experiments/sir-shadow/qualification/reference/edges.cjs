"use strict";
// Relations and inverse fields can arrive after the owner's member pages
// have sealed. Spill only integer contributions, never a public assertion.
const { assert, M, R } = require("./baseline/env.cjs");
const { postings } = require("./baseline/codec.cjs");
const { Tree, hex } = require("./baseline/store.cjs");
const { list, width } = require("./blocks.cjs");
const {
  zstdCompressSync: zip,
  zstdDecompressSync: unzip,
} = require("node:zlib");

function directories(db, kind, n, leaves) {
  if (!n) {
    assert(!leaves.length);
    return [0, 0, null];
  }
  assert.equal(leaves.length, Math.ceil(n / width));
  let h = 0;
  while (leaves.length > 1) {
    const next = [];
    for (let i = 0; i < leaves.length; i += width)
      next.push(db.put(kind + "/index", leaves.slice(i, i + width)));
    leaves = next;
    h++;
  }
  return [n, h, leaves[0]];
}
const limit = 32768;
class Edges {
  pending = new Map();
  total = 0;
  size = 0;
  peak = 0;
  bytes = 0;
  pieces = 0;
  dictionary = new Map();
  lex = [];
  classes = new Map();
  constructor(db, work, parts, inverse, lookup) {
    this.work = work;
    this.spills = 0;
    this.db = db;
    this.parts = parts;
    this.inverse = inverse;
    this.lookup = lookup;
    work.exec(
      "CREATE TABLE pieces(f INTEGER,page INTEGER,v BLOB);CREATE INDEX by_page ON pieces(f,page)",
    );
    work.exec(
      "CREATE TABLE heavy(slot,n,r,j,k,f,i,p);CREATE INDEX in_order ON heavy(slot,n,r,j);CREATE TABLE seen(slot,k,p,f,i,PRIMARY KEY(slot,k,p,f,i)) WITHOUT ROWID",
    );
    this.put = work.prepare("INSERT INTO pieces VALUES(?,?,?)");
    this.scan = work.prepare("SELECT v FROM pieces WHERE f=? AND page=?");
  }
  symbol(tag) {
    if (!this.dictionary.has(tag)) {
      this.dictionary.set(tag, this.lex.length);
      this.lex.push(tag);
    }
    return this.dictionary.get(tag);
  }
  add(at, owner, rank, seq, tag, ref, predicate) {
    const page = Math.floor(at.i / width),
      key = at.f + ":" + page;
    let block = this.pending.get(key);
    if (!block) this.pending.set(key, (block = { f: at.f, page, list: [] }));
    block.list.push([
      at.i % width,
      owner.n,
      rank,
      seq,
      this.symbol(tag),
      ref.f,
      ref.i,
      predicate === undefined ? -1 : this.symbol(predicate),
    ]);
    this.total++;
    if (++this.size >= 32768) this.flush();
  }
  flush() {
    for (const { f, page, list } of this.pending.values()) {
      const buf = zip(JSON.stringify(list));
      this.bytes += buf.length;
      this.pieces++;
      this.put.run(f, page, buf);
    }
    this.pending.clear();
    this.size = 0;
  }
  pair(src, dst, key, rank, seq) {
    this.add(src, src, rank, seq, "forward", dst, key);
    this.add(dst, src, rank, seq, "inverse", src, key);
  }
  member(r, k) {
    let seq = 0;
    postings(r, (name, subject) =>
      this.add(this.lookup(subject), k, 0, seq++, name, k),
    );
    const local = R.local(r);
    for (const { object } of R.closure(
      local.filter((a) => a.predicate === M.rdfType),
    )) {
      if (object.kind === "iri")
        this.add(k, k, 1, seq++, "class", k, object.value);
    }
    for (const a of local)
      if (
        a.object.kind === "iri" &&
        a.object.value.startsWith("urn:narys:sir:record:")
      )
        this.pair(k, this.lookup(a.object.value), a.predicate, 2, seq++);
    // Each member contributes at most one copy of each inverse triple.
    let j = 0;
    for (const a of this.inverse(r)) {
      assert.equal(a.object.value, r.id);
      this.pair(this.lookup(a.subject), k, a.predicate, 3, k.n * 1024 + j++);
      assert(j < 1024);
    }
  }
  relation(a, seq) {
    this.pair(
      this.lookup(a.sourceId),
      this.lookup(a.targetId),
      R.association(a).predicate,
      4,
      seq,
    );
  }
  // Destination fan-in has no relation to the member page width. A very
  // popular target may receive contributions from every file in the graph.
  *sorted(f, page, guard) {
    const work = [];
    let insert = null,
      count = 0;
    for (const { v } of this.scan.iterate(f, page)) {
      const row = JSON.parse(unzip(v, { maxOutputLength: 8 * 1024 * 1024 }));
      if (!insert && work.length + row.length > limit) {
        this.spills++;
        this.work.exec("DELETE FROM heavy;DELETE FROM seen");
        insert = this.work.prepare(
          "INSERT INTO heavy VALUES (?,?,?,?,?,?,?,?)",
        );
        for (const a of work) insert.run(...a);
        work.length = 0;
      }
      for (const a of row)
        if (insert) insert.run(...a);
        else work.push(a);
      count += row.length;
    }
    this.peak = Math.max(this.peak, count);
    if (!insert) {
      work.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
      yield* work;
    } else {
      guard.seen = this.work.prepare(
        "INSERT OR IGNORE INTO seen VALUES(?,?,?,?,?)",
      );
      const q = this.work.prepare(
        "SELECT * FROM heavy ORDER BY slot,n,r,j,rowid",
      );
      q.setReturnArrays(true);
      yield* q.iterate();
    }
  }
  file(part) {
    const pages = [],
      byType = new Map();
    for (let page = 0; page * width < part.n; page++) {
      const guard = {};
      const rows = Array(Math.min(width, part.n - page * width)).fill(null),
        dedup = new Set();
      for (const [slot, n, rank, seq, key, f, i, p] of this.sorted(
        part.f,
        page,
        guard,
      )) {
        assert(slot < rows.length && this.parts[f] && i < this.parts[f].n);
        const tag = this.lex[key],
          predicate = this.lex[p];
        if (tag === "class") {
          if (!byType.has(predicate)) byType.set(predicate, []);
          byType.get(predicate).push(page * width + slot);
          continue;
        }
        const ref = f === part.f ? i : { s: this.parts[f].s, i };
        if (p >= 0) {
          if (guard.seen) {
            if (!guard.seen.run(slot, key, p, f, i).changes) continue;
          } else {
            const triple = [slot, key, p, f, i].join("/");
            if (dedup.has(triple)) continue;
            dedup.add(triple);
          }
        }
        const row = (rows[slot] ??= {});
        const v = (row[tag] ??= { entries: [], leaves: [], n: 0 });
        if (v.entries.length === width) {
          v.leaves.push(this.db.put("overflow", v.entries));
          v.entries = [];
        }
        v.entries.push(p < 0 ? ref : [predicate, ref]);
        v.n++;
      }
      for (const row of rows)
        if (row)
          for (const k of Object.keys(row)) {
            const { entries, leaves, n } = row[k];
            if (leaves.length) {
              leaves.push(this.db.put("overflow", entries));
              row[k] = { pages: directories(this.db, "overflow", n, leaves) };
            } else row[k] = entries;
          }
      pages.push(this.db.put("edges", rows));
    }
    for (const [iri, slots] of byType) {
      if (!this.classes.has(iri)) this.classes.set(iri, []);
      this.classes.get(iri).push([part.s, list(this.db, "class", slots)]);
    }
    return directories(this.db, "edges", part.n, pages);
  }
  types() {
    const rows = [];
    for (const [iri, keys] of this.classes)
      rows.push([
        hex(iri),
        [iri, new Tree(this.db, "class-shards").build(keys)],
      ]);
    return new Tree(this.db, "types").build(rows);
  }
}
module.exports = { Edges, directories };
