"use strict";
// This writer only sees revision-independent shard keys, local slots and
// templates. No ID expansion or per-revision sort occurs in the durable index.
const { fs, worker, app, assert, log } = require("./baseline/env.cjs");
const { RecordKinds: K, ExtensionFields: F } = worker(
  "@narys/semantic-model/vocabulary",
);
const { boundaryKinds } = app("@narys/projection/structural-projection-read");
const { Blocks, all, list } = require("./blocks.cjs");
const { open } = require("./reader.cjs");
const { hex, Tree, footprint } = require("./baseline/store.cjs");
const { salt, ledger, changes, patch } = require("./directory.cjs");
const { pageKey, width } = require("./stable-keys.cjs");

function assemble(db, view, prev, stats) {
  const { m } = view;
  const fileTree = new Tree(view.db, "files");
  const pages = new Tree(db, "stable-pages"),
    owners = new Tree(db, "stable-owners");
  const update = new Map(),
    dirty = new Map(),
    types = new Map();
  function edit(page, owner, value) {
    const [target, block] = Array.isArray(page) ? page : [owner, page];
    const key = pageKey(target, block);
    if (!dirty.has(key)) dirty.set(key, new Map());
    dirty.get(key).set(owner, value);
  }
  function global(kind, s, rows) {
    if (!types.has(kind)) types.set(kind, new Map());
    types.get(kind).set(s, rows === null ? null : db.put("catalog", rows));
  }
  for (const [s, before, after] of changes(fileTree, prev?.files, m.files)) {
    stats.changedFiles++;
    const old = before && view.db.get("file", before),
      file = after && view.db.get("file", after);
    const signature = (f) =>
      hex(JSON.stringify([f.members, f.relations, f.assessments]));
    // Existing compact edges and evidence are read through the new content
    // root. Those two families never feed these additional postings.
    if (old && file && signature(old) === signature(file)) continue;
    stats.touched++;
    if (old) {
      const oldOwner = db.get("owner", owners.find(prev.owners, s));
      assert.equal(oldOwner.signature, signature(old));
      for (const page of oldOwner.pages) edit(page, s, null);
      for (const kind of oldOwner.kinds) global(kind, s, null);
    }
    if (!file) {
      update.set(s, null);
      continue;
    }
    const buckets = new Map(),
      catalog = new Map();
    function post(ref, tag, slot) {
      if (ref === undefined) return;
      const [to, x] = Number.isInteger(ref) ? [s, ref] : [ref.s, ref.i];
      assert(Number.isSafeInteger(x) && x >= 0);
      const n = Math.floor(x / width),
        key = pageKey(to, n);
      let section = buckets.get(key);
      if (!section) {
        section = { page: to === s ? n : [to, n], rows: {} };
        buckets.set(key, section);
      }
      const r = (section.rows[x % width] ??= {});
      (r[tag] ??= []).push(slot);
    }
    let slot = 0;
    for (const r of all(view.db, "members", file.members)) {
      const i = slot++;
      const index = (tag, ref) => post(ref, tag, i);
      const ext = (field) => r.extensions?.[field]?.[0];
      if (
        r.kind === K.SourceModule ||
        r.kind === K.WorkflowDefinition ||
        boundaryKinds.includes(r.kind)
      ) {
        if (!catalog.has(r.kind)) catalog.set(r.kind, []);
        catalog.get(r.kind).push([i, r.identity]);
      }
      if (r.kind === K.WorkflowStep || r.kind === K.WorkflowTransition)
        index("workflow", r.workflowId);
      if (r.kind === K.SemanticRoleClaim) index("roles", r.subjectId);
      if (r.kind === K.WrittenModuleReference) index("references", r.moduleId);
      if (r.kind === K.ModuleReferenceResolution)
        index("resolutions", r.referenceId);
      if (r.kind === K.NextjsAppRouter.ComponentUse)
        index("uses", ext(F.NextjsAppRouter.ComponentReference));
      if (r.kind === K.AuthBackendBridge.AuthHandoffAssessment)
        index("auth", ext(F.AuthBackendBridge.AssessedHttpOperation));
      if (r.kind === K.Frontend.OutboundHttpRequest)
        index("outbound", ext(F.Frontend.RequestCallSite));
      if (r.kind === K.FrontendBackendBridge.ReceiverAssessment)
        index("receiver", ext(F.FrontendBackendBridge.AssessedRequest));
      if (r.kind === K.BackendSqlBridge.WriteClaim) {
        index("claims-by-handoff", ext(F.BackendSqlBridge.BackendHandoff));
        index("claims-by-effect", ext(F.BackendSqlBridge.SqlWriteEffect));
      }
      if (r.kind === K.SqlDatabase.StatementEffect)
        index(
          "effects-by-target-reference",
          ext(F.SqlDatabase.ActionTargetReference),
        );
      if (r.kind === K.SqlDatabase.TargetReference)
        index("target-references-by-table", ext(F.SqlDatabase.ResolvesTo));
      if (r.kind === K.BehaviorPath)
        index("paths-by-continuation", r.nextPathId);

      // Join these two indexes on read. A changed binding can redirect an
      // incoming call without rewriting any unchanged caller contribution.
      if (r.kind === K.TargetBinding) index("byCallable", r.callableId);
      if (r.kind === K.CallSite)
        for (const binding of r.applicableBindingIds)
          index("byBinding", binding);
    }
    stats.records += slot;
    slot = 0;
    for (const [a] of all(view.db, "relations", file.relations)) {
      post(a.sourceId, "out/" + a.kind, slot);
      post(a.targetId, "in/" + a.kind, slot++);
    }
    stats.relations += slot;
    slot = 0;
    for (const a of all(view.db, "assessments", file.assessments))
      post(a.subjectId, "coverage", slot++);
    stats.coverage += slot;
    for (const [, part] of buckets) {
      for (const row of Object.values(part.rows))
        for (const tag of Object.keys(row))
          row[tag] = list(db, "bucket", row[tag]);
      edit(part.page, s, part.rows);
    }
    for (const [kind, rows] of catalog) global(kind, s, rows);
    update.set(
      s,
      db.put("owner", {
        signature: signature(file),
        pages: [...buckets.values()].map((v) => v.page),
        kinds: [...catalog.keys()],
      }),
    );
  }
  // Old contributions can span many targets. Remove postings by emitter
  // before adding replacements, even when the recipient shard did not change.
  const next = new Map();
  for (const [key, edits] of dirty) {
    const leaf = prev && pages.find(prev.pages, key);
    const group = new Map(leaf ? db.get("post", leaf) : []);
    for (const [s, v] of edits) v === null ? group.delete(s) : group.set(s, v);
    const rows = [...group.keys()].sort().map((k) => [k, group.get(k)]);
    next.set(key, rows.length ? db.put("post", rows) : null);
  }
  const catalog = {};
  for (const kind of [
    ...new Set([...Object.keys(prev?.catalog ?? {}), ...types.keys()]),
  ].sort()) {
    const tree = new Tree(db, "catalog/" + kind);
    const root = patch(tree, prev?.catalog[kind], types.get(kind) ?? new Map());
    const [branch, rows] = tree.get(root);
    if (branch || rows.length) catalog[kind] = root;
  }
  stats.pages = next.size;
  return db.put(salt, {
    content: view.root,
    files: m.files,
    pages: patch(pages, prev?.pages, next),
    owners: patch(owners, prev?.owners, update),
    catalog,
  });
}
function activate(dir, source, index, expected, prior) {
  const start = performance.now();
  const fail = () => {
    throw Error("public expansion prohibited");
  };
  const v = open(source, index, {
    pointOnly: true,
    onIdentity: fail,
    onRecord: fail,
  });
  let db, root, bytes;
  const stats = {
    changedFiles: 0,
    touched: 0,
    records: 0,
    relations: 0,
    coverage: 0,
    pages: 0,
  };
  try {
    assert.equal(expected.snapshotId, v.snapshotId);
    assert.equal(expected.root, v.root);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    bytes = footprint(dir).size;
    db = new Blocks(dir, true);
    db.begin();
    const table = ledger(db, true);
    let prev;
    if (prior) {
      assert.equal(table.lookup(prior.content), prior.root);
      prev = db.get(salt, prior.root);
      assert.equal(prev.content, prior.content);
    }
    root = table.lookup(v.root);
    if (root) {
      const cached = db.get(salt, root);
      assert.equal(cached.content, v.root);
      assert.equal(cached.files, v.m.files);
    } else {
      root = assemble(db, v, prev, stats);
      table.insert(v.root, root);
    }
    db.commit();
  } finally {
    db?.close();
    v.db.close();
  }
  const total = footprint(dir).size;
  return {
    index,
    root,
    snapshotId: v.snapshotId,
    content: v.root,
    bytes: total,
    delta: total - bytes,
    ms: performance.now() - start,
    ...stats,
    rows: stats.records + stats.relations + stats.coverage,
    addedBlocks: Object.values(db.counts).reduce((a, c) => a + c.added, 0),
    payload: Object.values(db.counts).reduce((a, c) => a + c.bytes, 0),
    reads: v.db.reads,
    indexReads: db.reads,
    peakKiB: process.resourceUsage().maxRSS,
  };
}
if (require.main === module) {
  const index = Number(process.argv[2]),
    { OUT, S, SRCSTORE } = process.env;
  const read = (k, i) =>
    JSON.parse(
      fs
        .readFileSync(OUT + "/" + k + ".jsonl", "utf8")
        .trim()
        .split("\n")[i],
    );
  log(
    activate(
      S + "/persistent",
      SRCSTORE,
      index,
      read("compact", index),
      index ? read("active", index - 1) : null,
    ),
  );
}
module.exports = { activate, assemble };
