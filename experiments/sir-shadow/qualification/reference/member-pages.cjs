"use strict";
const { assert } = require("./baseline/env.cjs");
const { width } = require("./blocks.cjs");
const { directories } = require("./edges.cjs");
const {
  zstdCompressSync: zip,
  zstdDecompressSync: unzip,
} = require("node:zlib");

// One partial page per active file. Eviction and unresolved references spill
// to the private workspace. Sealed pages go straight to the archive.
class Members {
  hot = new Map();
  spilled = 0;
  retries = 0;
  sealed = 0;
  bytes = 0;
  hitHigh = 0;
  constructor(db, work, parts, encode) {
    this.db = db;
    this.parts = parts;
    this.encode = encode;
    work.exec(
      "CREATE TABLE partial(f INTEGER,p INTEGER,v BLOB,PRIMARY KEY(f,p)) WITHOUT ROWID",
    );
    this.put = work.prepare("INSERT OR REPLACE INTO partial VALUES(?,?,?)");
    this.pop = work.prepare(
      "DELETE FROM partial WHERE f=? AND p=? RETURNING v",
    );
    this.scan = work.prepare("SELECT f,p,v FROM partial ORDER BY f,p");
  }
  park(part) {
    const values = this.hot.get(part);
    this.bytes -= part.used;
    part.used = 0;
    this.hot.delete(part);
    if (values.length) this.seal(part, values, false);
  }
  seal(part, values, final) {
    const index = part.pages.length;
    const defer = values.some((r) => r.id !== null);
    if (defer || values.length < width) {
      const val = zip(JSON.stringify(values));
      this.put.run(part.f, index, val);
      this.spilled += val.length;
      if (final || values.length === width) part.pages.push(null);
    } else {
      part.pages.push(this.db.put("members", values));
      this.sealed++;
    }
  }
  push(part, row, size) {
    let pending = this.hot.get(part);
    if (!pending) {
      const before = this.pop.get(part.f, part.pages.length);
      const raw =
        before && unzip(before.v, { maxOutputLength: 32 * 1024 * 1024 });
      pending = raw ? JSON.parse(raw) : [];
      part.used = raw?.length ?? 0;
      this.bytes += part.used;
    } else this.hot.delete(part);
    this.hot.set(part, pending);
    pending.push(row);
    this.bytes += size;
    part.used += size;
    if (part.used > 32 * 1024 * 1024) throw Error("member page input limit");
    if (pending.length === width) this.park(part);
    this.hitHigh = Math.max(this.hitHigh, this.bytes);
    while (this.hot.size > 32 || this.bytes > 4 * 1024 * 1024)
      this.park(this.hot.keys().next().value);
  }
  finish() {
    for (const [part, values] of this.hot) this.seal(part, values, true);
    this.hot.clear();
    for (const { f, p, v } of this.scan.iterate()) {
      const part = this.parts[f];
      // An evicted tail may be the last page of a file that never resumed.
      if (
        p === part.pages.length &&
        p === Math.floor(part.n / width) &&
        part.n % width
      )
        part.pages.push(null);
      assert.equal(part.pages[p], null);
      const rows = JSON.parse(unzip(v, { maxOutputLength: 32 * 1024 * 1024 }));
      assert.equal(rows.length, Math.min(width, part.n - p * width));
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].id === null) continue;
        rows[i] = this.encode(rows[i], true);
        this.retries++;
      }
      part.pages[p] = this.db.put("members", rows);
    }
    for (const part of this.parts) {
      assert(!part.pages.includes(null));
      part.members = directories(this.db, "members", part.n, part.pages);
      delete part.pages;
    }
  }
}
module.exports = { Members };
