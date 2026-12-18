"use strict";
const { assert } = require("./baseline/env.cjs");
const { limit } = require("./baseline/store.cjs");

// Difference on the content-addressed compact file directory. A split or
// collapse only needs a local merge at the changed radix prefix.
function* changes(tree, oldRoot, newRoot) {
  if (oldRoot === newRoot) return;
  const before = oldRoot ? tree.get(oldRoot) : [0, []];
  const after = newRoot ? tree.get(newRoot) : [0, []];
  if (before[0] === 1 && after[0] === 1) {
    const old = new Map(before[1]),
      next = new Map(after[1]);
    for (const k of new Set([...old.keys(), ...next.keys()]))
      yield* changes(tree, old.get(k), next.get(k));
    return;
  }
  const old = new Map(oldRoot ? tree.all(oldRoot) : []),
    next = new Map(newRoot ? tree.all(newRoot) : []);
  for (const key of new Set([...old.keys(), ...next.keys()]))
    if (old.get(key) !== next.get(key))
      yield [key, old.get(key), next.get(key)];
}
// Batched copy on write. Flush each affected page once. Leave no intermediate
// path per key. A deletion can collapse a branch, just as a fresh build would.
function patch(tree, root, edits, depth = 0) {
  if (root && edits.size === 0) return root;
  const [branch, rows] = root ? tree.get(root) : [0, []];
  const map = new Map(rows);
  if (!branch) {
    for (const [k, v] of edits) v === null ? map.delete(k) : map.set(k, v);
    if (depth && !map.size) return null;
    return tree.build([...map], depth);
  }
  const groups = new Map();
  let removing = false;
  for (const [k, v] of edits) {
    assert(k[depth]);
    if (v === null) removing = true;
    if (!groups.has(k[depth])) groups.set(k[depth], new Map());
    groups.get(k[depth]).set(k, v);
  }
  for (const [n, g] of groups) {
    const value = patch(tree, map.get(n), g, depth + 1);
    if (value === null) map.delete(n);
    else map.set(n, value);
  }
  if (!map.size && depth) return null;
  const sorted = [...map.keys()].sort().map((k) => [k, map.get(k)]);
  if (removing) {
    const all = [];
    for (const [, d] of sorted) {
      const [b, part] = tree.get(d);
      if (b || part.length + all.length > limit) return tree.branch(sorted);
      all.push(...part);
    }
    return tree.build(all, depth);
  }
  return tree.branch(sorted);
}
const salt = "compact-persistent-v1";
function ledger(db, write = false) {
  if (write)
    db.db.exec(
      "CREATE TABLE IF NOT EXISTS directory(content BLOB PRIMARY KEY, digest BLOB NOT NULL) WITHOUT ROWID",
    );
  return {
    lookup(content) {
      const value = db.db
        .prepare("SELECT digest FROM directory WHERE content=?")
        .get(Buffer.from(content, "hex"))?.digest;
      if (value) return Buffer.from(value).toString("hex");
    },
    insert(content, root) {
      assert(write);
      db.db
        .prepare("INSERT INTO directory VALUES(?,?)")
        .run(Buffer.from(content, "hex"), Buffer.from(root, "hex"));
    },
  };
}
module.exports = { salt, ledger, changes, patch };
