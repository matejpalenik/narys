"use strict";
// This independent consumer receives only a closed archive and the original source scope.
const { I, assert } = require("./baseline/env.cjs");
const { all, at } = require("./blocks.cjs");
const { sequence } = require("./reader.cjs");
const { address, resolve } = require("./addresses.cjs");
const { mapBody } = require("./baseline/codec.cjs");
const { Tree } = require("./baseline/store.cjs");
const { inputRows } = require("./baseline/native.cjs");

function lanes(view, x) {
  const { m, db, decode, run } = view;
  assert.deepEqual(view.origin, x.origin);
  assert.equal(run.startedAt, x.startedAt);
  assert.deepEqual(m.workspaceRoots, x.workspaceRoots ?? []);
  assert.deepEqual(
    new Map(new Tree(db, "inputs").all(m.inputs)),
    new Map(inputRows(x)),
  );
  const source = decode.record(resolve(null, m.primary));
  const { schemaVersion, analysisMode, ontology } = m;
  const meta = {
    schemaVersion,
    analysisMode,
    ontology,
    sourceRevisionId: source.id,
    run,
  };
  let n = 0,
    a = 0;
  for (const [, part] of view.files()) {
    n += part.members[0];
    a += part.relations[0];
  }
  const ref = (s) => (x) => decode.publicId(resolve(s, x));
  function* members(verify) {
    let count = 0,
      f,
      part;
    for (const [s, i, v] of sequence(view, "members")) {
      const k = address(s, i),
        r = decode.record(k, v);
      count++;
      if (verify) {
        if (s !== f) {
          part = view.file(s);
          f = s;
        }
        const kept =
          part.evidence && at(db, "ranges", part.evidence.ranges, i) !== null;
        yield [r, kept ? view.excerpt(k) : null];
      } else yield r;
    }
    assert.equal(count, n);
  }
  function* relations() {
    for (const [s, , [a, b]] of sequence(view, "relations")) {
      const r = mapBody(a, ref(s)),
        p = mapBody(b, ref(s));
      assert.equal(r.id, null);
      assert.equal(p.associationId, null);
      p.associationId = r.id = I.associationId(r.kind, r.sourceId, r.targetId);
      for (const support of p.supports) {
        assert.equal(support.runId, null);
        support.runId = run.id;
      }
      yield [r, p];
    }
  }
  function* coverage() {
    for (const [s, , item] of sequence(view, "assessments"))
      yield mapBody(item, ref(s));
  }
  function* contexts() {
    if (m.contexts)
      for (const item of all(db, "contexts", m.contexts))
        yield mapBody(item, ref(null));
  }
  return { members, relations, coverage, contexts, meta, n, a, source };
}
module.exports = { lanes };
