"use strict";
const { assert } = require("./baseline/env.cjs");
const { Tree } = require("./baseline/store.cjs");
const { address } = require("./addresses.cjs");
const { all, scan } = require("./blocks.cjs");
const { salt, ledger } = require("./directory.cjs");
const { pageKey, width } = require("./stable-keys.cjs");

// On-disk pages never contain an absolute rank or a revision-specific ID.
// The compact archive already owns run-length recipes for producer order.
function load(db, pin, view, step) {
  const { root } = pin;
  assert.equal(ledger(db).lookup(view.root), root);
  const m = db.get(salt, root);
  assert.equal(m.content, view.root);
  assert.equal(m.files, view.m.files);
  const tree = new Tree(db, "stable-pages");
  const order = new Map(),
    catalogs = new Map();
  function ranks(kind) {
    if (!order.has(kind)) {
      const map = new Map();
      let rank = 0;
      for (const [s, n] of all(view.db, "order", view.m.order[kind])) {
        step();
        const entries = map.get(s) ?? [];
        const prev = entries.at(-1);
        entries.push([prev ? prev[0] + prev[2] : 0, rank, n]);
        map.set(s, entries);
        rank += n;
      }
      order.set(kind, map);
    }
    return order.get(kind);
  }
  function rank([s, i], kind) {
    const runs = ranks(kind).get(s);
    let a = 0,
      b = runs.length;
    while (a + 1 < b) {
      const j = (a + b) >>> 1;
      if (runs[j][0] <= i) a = j;
      else b = j;
    }
    const [start, global, n] = runs[a];
    assert(i >= start && i < start + n);
    return global + i - start;
  }
  const compare = (x, y, k = "members") =>
    x[0] === y[0] ? x[1] - y[1] : rank(x, k) - rank(y, k);
  function rows([s, i], tag) {
    const hash = tree.find(m.pages, pageKey(s, Math.floor(i / width)));
    if (!hash) return [];
    const result = [];
    for (const [owner, entries] of db.get("post", hash)) {
      step();
      const bucket = entries[i % width]?.[tag];
      if (!bucket) continue;
      for (const x of scan(db, "bucket", bucket)) {
        step();
        result.push([owner, x]);
      }
    }
    if (result.length > 1)
      result.sort((a, b) =>
        compare(
          a,
          b,
          tag.startsWith("in/")
            ? "relations"
            : tag === "coverage"
              ? "assessments"
              : "members",
        ),
      );
    return result;
  }
  function catalog(kind, sorted) {
    const key = (sorted ? "ordered/" : "producer/") + kind;
    if (catalogs.has(key)) return catalogs.get(key);
    const root = m.catalog[kind],
      entries = [];
    if (root) {
      for (const [s, t] of new Tree(db, "catalog/" + kind).all(root)) {
        for (const [i, identity] of db.get("catalog", t)) {
          step();
          const id = sorted
            ? view.decode.fromPage(address(s, i), { identity })
            : null;
          entries.push({ pos: [s, i], id });
        }
      }
      entries.sort((x, y) =>
        sorted
          ? x.id < y.id
            ? -1
            : Number(x.id > y.id)
          : compare(x.pos, y.pos),
      );
    }
    const items = entries.map((e) => e.pos);
    catalogs.set(key, items);
    return items;
  }
  return {
    rows,
    compare,
    catalog,
    clear(reuseCatalog) {
      order.clear();
      // The order of local addresses is specific to this one opened binding.
      // Keep at most 16,384 positions and no responses, public IDs or records.
      if (
        !reuseCatalog ||
        [...catalogs.values()].reduce((n, r) => n + r.length, 0) > 16384
      )
        catalogs.clear();
    },
  };
}
module.exports = { load };
