"use strict";
const { assert } = require("./baseline/env.cjs");
const { layout } = require("./bridge.cjs");
const { Sorted, root } = require("./sorted.cjs"),
  { createHash } = require("node:crypto");
class Native {
  constructor(db, folder, source, bound = 1024) {
    this.db = db;
    this.origin = source;
    this.bound = bound;
    this.explicitRecords = new Sorted(folder, "explicit", 1024 * 1024);
    this.bindings = new Sorted(folder, "bindings", 8 * 1024 * 1024);
    this.pages = new Sorted(folder, "pages", 1024 * 1024);
    this.rows = [];
    this.chunk = layout();
    db.exec(
      "CREATE TABLE blocks(p TEXT,d TEXT,PRIMARY KEY(p,d)) WITHOUT ROWID",
    );
    this.store = db.prepare("INSERT OR IGNORE INTO blocks VALUES(?,?)");
  }
  push(record) {
    this.rows.push(record);
    if (this.rows.length >= this.bound) this.flush();
  }
  flush() {
    if (!this.rows.length) return;
    const { members, bindings, explicit } = this.chunk(this.origin, this.rows);
    this.rows = [];
    for (const [k, items] of members)
      for (const d of items) this.store.run(k, d);
    for (const value of bindings) this.bindings.push(value);
    for (const value of explicit) this.explicitRecords.push(value);
  }
  seal() {
    this.flush();
    this.bindings.seal();
    this.explicitRecords.seal();
    let prev,
      h,
      blocks = 0,
      first = true;
    const finish = () => {
      if (h) this.pages.push(h.update("]").digest("hex"));
    };
    for (const { p, d } of this.db
      .prepare("SELECT p,d FROM blocks ORDER BY p,d")
      .iterate()) {
      if (p !== prev) {
        finish();
        prev = p;
        h = createHash("sha256").update("narys:sir:page:v1\0[");
        first = true;
      }
      if (!first) h.update(",");
      h.update(JSON.stringify(d));
      first = false;
      blocks++;
    }
    finish();
    this.pages.seal();
    this.count = blocks;
  }
  final(metadata, runs, links, n) {
    const manifest = {
      metadata,
      pages: this.pages,
      bindings: this.bindings,
      explicitRecords: this.explicitRecords,
      provenance: {
        runs,
        associations: links,
        facts: { defaultRun: n === 0 ? null : runs[0].id, explicit: [] },
      },
    };
    const id =
      "urn:narys:sir:assembly:v1:" + root(manifest, "narys:sir:assembly:v1\0");
    return {
      id,
      pages: this.pages.length,
      blocks: this.count,
      explicitFacts: 0,
    };
  }
}
module.exports = { Native };
