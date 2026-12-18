"use strict";
const { I, assert } = require("./baseline/env.cjs");
const { policy, registry, mapBody, must } = require("./baseline/codec.cjs");
const { inputRows, exportDraft } = require("./baseline/native.cjs");
const { Tree, hex } = require("./baseline/store.cjs");
const { address, resolve, decoder } = require("./addresses.cjs");
const { Blocks, all, at, scan } = require("./blocks.cjs");
const { excerpt } = require("./evidence.cjs");
function split(key) {
  if (typeof key !== "string" || !/^[a-f0-9]{64}:(0|[1-9]\d*)$/.test(key))
    throw Error("bad locator");
  return [key.slice(0, 64), Number(key.slice(65))];
}
function open(dir, index, options = {}) {
  const db = new Blocks(dir);
  db.onFetch = options.onFetch;
  try {
    const native = require("./receipt.cjs").readNative(db, index);
    const { root, revision, run, m } = native;
    const grant = options.privateView
      ? undefined
      : require("./binding.cjs").readGrant(db, index, native);
    const snapshotId = grant?.snapshotId;
    assert.equal(m.policy, policy);
    assert.equal(m.registry, registry);
    assert.equal(m.producer, run.producer);
    assert.equal(m.version, run.producerVersion);
    const origin = { repository: m.repository, revision };
    const tree = new Tree(db, "files");
    function file(s) {
      const key = tree.find(m.files, s);
      if (!key) throw Error("absent file");
      return db.get("file", key);
    }
    function find(key) {
      const [s, i] = split(key);
      return at(db, "members", file(s).members, i);
    }
    function bytes(key) {
      const [s, i] = split(key);
      return excerpt(db, file(s).evidence, i);
    }
    const decode = decoder(origin, find, options);
    function get(ticket) {
      if (
        !snapshotId ||
        ticket.root !== root ||
        ticket.snapshotId !== snapshotId
      )
        throw Error("stale scope");
      const r = decode.record(ticket.key);
      if (ticket.id !== r.id) throw Error("mismatched public identity");
      return r;
    }
    function* neighbours(key, tag) {
      const [s, i] = split(key),
        edges = at(db, "edges", file(s).edges, i);
      if (!edges || !Object.hasOwn(edges, tag)) return;
      for (const v of scan(db, "overflow", edges[tag])) {
        yield Array.isArray(v) ? [v[0], resolve(s, v[1])] : resolve(s, v);
      }
    }
    function* byType(iri) {
      const found = new Tree(db, "types").find(m.types, hex(iri));
      if (!found) return;
      assert.equal(found[0], iri);
      for (const [s, v] of new Tree(db, "class-shards").all(found[1]))
        for (const i of scan(db, "class", v)) yield address(s, i);
    }
    function* files() {
      if (options.pointOnly) throw Error("full directory scan prohibited");
      for (const [s, d] of tree.all(m.files)) yield [s, db.get("file", d)];
    }
    function* kept() {
      for (const [s, part] of files()) {
        if (!part.evidence) continue;
        let i = 0;
        for (const row of all(db, "ranges", part.evidence.ranges)) {
          if (row !== null) yield address(s, i);
          i++;
        }
      }
    }
    return {
      db,
      root,
      m,
      origin,
      snapshotId,
      grant,
      run,
      find,
      file,
      files,
      kept,
      decode,
      get,
      neighbours,
      byType,
      excerpt: bytes,
    };
  } catch (e) {
    db.close();
    throw e;
  }
}
// Replay from the store alone. Empty or truncated order runs and unused rows fail.
function* sequence(view, kind) {
  const { m, db } = view,
    streams = new Map();
  for (const [s, file] of view.files()) streams.set(s, { i: 0, v: file[kind] });
  for (const [s, n] of all(db, "order", m.order[kind])) {
    assert(Number.isSafeInteger(n) && n > 0);
    const state = must(streams, s);
    for (let j = 0; j < n; j++) {
      yield [s, state.i, at(db, kind, state.v, state.i++)];
    }
  }
  for (const v of streams.values()) assert.equal(v.i, v.v[0]);
}
function restore(view) {
  const { m, origin, run } = view;
  const raw = new Map(),
    ordered = [];
  for (const [s, i, r] of sequence(view, "members")) {
    const k = address(s, i);
    raw.set(k, r);
    ordered.push([k]);
  }
  const d = decoder(origin, (k) => must(raw, k));
  const records = ordered.map(([key]) => d.record(key, raw.get(key)));
  raw.clear();
  const coverage = [],
    associations = [],
    links = [];
  for (const [s, , a] of sequence(view, "assessments"))
    coverage.push(mapBody(a, (x) => d.publicId(resolve(s, x))));
  for (const [s, , [a, b]] of sequence(view, "relations")) {
    const ref = (x) => d.publicId(resolve(s, x));
    const r = mapBody(a, ref),
      p = mapBody(b, ref);
    r.id = I.associationId(r.kind, r.sourceId, r.targetId);
    p.associationId = r.id;
    for (const support of p.supports) support.runId = run.id;
    associations.push(r);
    links.push(p);
  }
  const body = {
    schemaVersion: m.schemaVersion,
    sourceRevisionId: d.publicId(resolve(null, m.primary)),
    analysisMode: m.analysisMode,
    ontology: m.ontology,
    records,
    associations,
    contexts: m.contexts
      ? Array.from(all(view.db, "contexts", m.contexts), (c) =>
          mapBody(c, (x) => d.publicId(resolve(null, x))),
        )
      : [],
    coverage,
    provenance: { runs: [run], associations: links },
  };
  return { body, ordered };
}
function inspect(view, ids, bag) {
  const { db, m } = view,
    classes = bag(),
    edges = bag(),
    forward = bag(),
    inverse = bag(),
    byRelation = {};
  for (const [k, [iri]] of new Tree(db, "types").all(m.types)) {
    assert.equal(hex(iri), k);
    for (const key of view.byType(iri)) classes.add([must(ids, key), iri]);
  }
  let count = 0;
  for (const [s, file] of view.files()) {
    assert.equal(file.edges[0], file.members[0]);
    let i = 0;
    for (const row of all(db, "edges", file.edges)) {
      const id = must(ids, address(s, i++));
      count++;
      if (!row) continue;
      for (const [tag, items] of Object.entries(row)) {
        for (const entry of scan(db, "overflow", items)) {
          if (tag === "forward" || tag === "inverse") {
            const [p, dst] = entry,
              b = must(ids, resolve(s, dst));
            if (tag === "forward") forward.add([id, p, b]);
            else inverse.add([b, p, id]);
          } else {
            edges.add([tag, id, must(ids, resolve(s, entry))]);
            byRelation[tag] = (byRelation[tag] ?? 0) + 1;
          }
        }
      }
    }
  }
  assert.equal(count, ids.size);
  return {
    postings: edges.finish(),
    byRelation,
    indexes: {
      classes: classes.finish(),
      forward: forward.finish(),
      inverse: inverse.finish(),
    },
  };
}
module.exports = {
  sequence,
  split,
  open,
  restore,
  inspect,
  exportDraft,
  inputRows,
};
