"use strict";
// Compare two revisions of the same selected input tree in the independent workload.
const { assert, log, fs } = require("./baseline/env.cjs");
const { all } = require("./blocks.cjs");
const { open } = require("./reader.cjs");
const { S, OUT } = process.env;
const writes = fs
  .readFileSync(OUT + "/packed.jsonl", "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse);
const first = open(S + "/persistent", 0),
  last = open(S + "/persistent", writes.length - 1);
try {
  assert.equal(first.m.inputs, last.m.inputs);
  assert.notEqual(first.origin.revision, last.origin.revision);
  const rows = (v) => Array.from(all(v.db, "contexts", v.m.contexts));
  const a = rows(first),
    b = rows(last);
  assert(a.length > 0 && a.length === b.length);
  const newKeys = b.filter((r) => !a.some((s) => s.id === r.id)).length;
  const changed = new Set();
  let order = 0,
    files = 0;
  for (const [s, f] of first.files()) {
    const g = last.file(s);
    assert.equal(f.members[0], g.members[0]);
    if (JSON.stringify(f.members) === JSON.stringify(g.members)) continue;
    files++;
    const next = all(last.db, "members", g.members);
    for (const r of all(first.db, "members", f.members)) {
      const q = next.next().value;
      if (JSON.stringify(q) === JSON.stringify(r)) continue;
      changed.add(r.kind);
      assert.equal(q.kind, r.kind);
      if (JSON.stringify(q.evidenceIds) !== JSON.stringify(r.evidenceIds)) {
        const sorted = (l) => l.map((p) => JSON.stringify(p)).sort();
        assert.deepEqual(sorted(q.evidenceIds), sorted(r.evidenceIds));
        order++;
      }
    }
  }
  const tail = writes.at(-1);
  log({
    sameSelectedTree: true,
    reusedContent: first.root === last.root,
    contexts: b.length,
    newKeys,
    filesWithMemberChanges: files,
    changedKinds: [...changed],
    reorderedEvidence: order,
    archiveBlocks: tail.archiveBlocks,
    indexBlocks: tail.indexBlocks,
    payload: tail.archiveBytes + tail.indexBytes,
    growth: tail.delta,
  });
} finally {
  first.db.close();
  last.db.close();
}
