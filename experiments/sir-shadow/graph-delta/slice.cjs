'use strict';
const { assert, I, M } = require('../qualification/reference/baseline/env.cjs');
const { address, resolve, decoder } = require('../qualification/reference/addresses.cjs');
const { mapBody } = require('../qualification/reference/baseline/codec.cjs');
const { at } = require('../qualification/reference/blocks.cjs');
const { ordinal, distinct } = require('../assembly/layout.cjs');
const { publishedClaims } = require('../qualification/reference/bridge.cjs').terms();
const { excerpt } = require('../qualification/reference/evidence.cjs');
const { Batch } = require('../export-split/native.cjs');

// The existing integrity check enumerates one complete group per subject.
// Remember the number of intrinsic statements for the cut, independently
// of the record schema and direct-provenance cache.
class Counts extends Batch {
  #counts = new WeakMap();
  #bodies = new Map();
  bodyEdge(root) {
    assert.equal(this.#bodies.get(root.ownerId), root.id, 'missing verified body edge');
  }
  graph(original) {
    return super.graph({
      verify: (snapshot, checks) =>
        original.verify(snapshot, {
          get: checks.get,
          inspect: (group) => {
            if (group.record.kind === 'Callable')
              for (const s of group.statements) {
                if (s.predicate !== M.derived.body) continue;
                assert.equal(s.object.kind, 'iri');
                assert(!this.#bodies.has(s.subject), 'duplicate body edge');
                this.#bodies.set(s.subject, s.object.value);
              }
            this.#counts.set(group.record, group.statements.length - group.associations.size);
            checks.inspect(group);
          },
        }),
    });
  }
  count(r) {
    const n = this.#counts.get(r);
    assert(Number.isSafeInteger(n) && n >= 0, 'unverified subject');
    return n;
  }
}

// At a seed every file is present in global producer order. After an edit
// only the fully revisited files get new body totals. Counts are an extra
// check on the later export, never sufficient to establish equivalence.
function account(result, plan, replay, batch, previous, locations) {
  const { next, active } = plan;
  if (!next) return;
  const { records } = result.graph;
  let inherited = 0,
    inheritedRoots = 0,
    spans = 0,
    omitted = 0,
    hiddenCoverage = 0;
  for (const p of replay.files) {
    const part = next.parts.get(p.s);
    const { cut, extra } = part;
    spans += cut.spans;
    if (active && !active.has(p.s)) {
      part.intrinsic = previous.parts.get(p.s).intrinsic;
      part.roots = previous.parts.get(p.s).roots;
      inheritedRoots += part.roots;
      inherited += part.intrinsic;
      omitted += p.n - cut.declarations.size - extra.size;
      hiddenCoverage += p.vectors.assessments[0] - cut.coverage.length;
      continue;
    }
    part.intrinsic = 0;
    part.roots = 0;
    for (let i = 0; i < p.n; i++) {
      if (cut.declarations.has(i) || extra.has(i)) continue;
      const r = locations ? locations.get(p.s)[i] : records[ordinal(p, i)];
      part.intrinsic += batch.count(r);
      // The RDF mapper emits a placement root on its callable subject.
      // Its source, target and support are in the same immutable owner.
      if (r.placement?.kind === 'root') {
        batch.bodyEdge(r);
        part.intrinsic++;
        part.roots++;
      }
    }
  }
  const { work } = replay;
  assert.equal(omitted + records.length, work.members);
  const proof = result.proof;
  if (!active) {
    assert.equal(proof.verified, spans);
    assert.equal(proof.retained, work.retained);
  } else {
    assert.equal(result.metrics.coverage + hiddenCoverage, work.assessments);
    proof.inventory = {
      records: work.members,
      associations: work.relations,
      coverage: work.assessments,
      verified: spans,
      retained: work.retained,
      facts: proof.current.n + inherited,
    };
  }
  Object.assign(plan.metrics, { omitted, inherited, hiddenCoverage, inheritedRoots });
}

function association([a, b], ref, run) {
  const row = mapBody(a, ref),
    support = mapBody(b, ref);
  assert.equal(row.id, null);
  assert.equal(support.associationId, null);
  row.id = support.associationId = I.associationId(row.kind, row.sourceId, row.targetId);
  for (const s of support.supports) {
    assert.equal(s.runId, null);
    s.runId = run.id;
  }
  return [row, support];
}
function same(row, stream) {
  const next = stream.next();
  assert(
    !next.done && JSON.stringify(row) === JSON.stringify(next.value),
    'compact round trip differs',
  );
}

// Open only the selected slots. In particular there is no all-record
// sequence, scan of skipped keys or repository-wide ordering of facts.
function slice(view, plan, replay, x) {
  const sources = new Map(x.files.map((f) => [f.path, f.bytes]));
  let excerpts = 0;
  const { db, m, run, decode } = view;
  const locations = new Map(),
    members = [],
    relations = [],
    assessments = [];
  const scratch = decoder(replay.origin, view.find, { maxMemo: 32768 });
  const byRank = (a, b) => a[0] - b[0];
  for (const p of replay.files) {
    const s = p.s,
      part = plan.next.parts.get(s),
      active = plan.active.has(s);
    const read = (kind, i) => at(db, kind, p.vectors[kind], i);
    const ref = (v) => decode.publicId(resolve(s, v));
    const local = (v) => scratch.publicId(resolve(s, v));
    const expected = (lane) => (active ? distinct(replay.stage, p, lane) : null);
    const rows = expected('members'),
      links = expected('relations'),
      cov = expected('assessments');
    const kept = new Set(part.cited);
    const cite = (ref) => {
      if (Number.isInteger(ref)) kept.add(ref);
    };
    const slots = [];
    if (active) locations.set(s, slots);
    function member(i) {
      const key = address(s, i),
        row = read('members', i);
      if (active) {
        same(scratch.record(key, row), rows);
        if (publishedClaims.has(row.kind)) row.evidenceIds.forEach(cite);
      }
      const record = decode.record(key, row);
      if (active) slots.push(record);
      members.push([ordinal(p, i), record]);
    }
    if (active) for (let i = 0; i < p.n; i++) member(i);
    else {
      for (const i of part.cut.declarations) member(i);
      for (const i of part.extra) member(i);
    }
    for (let i = 0; i < p.vectors.relations[0]; i++) {
      const pair = read('relations', i);
      if (active) {
        same(association(pair, local, run)[0], links);
        for (const support of pair[1].supports) support.evidenceIds.forEach(cite);
      }
      relations.push([ordinal(p, i, 'relations'), ...association(pair, ref, run)]);
    }
    if (active) {
      assert.equal(kept.size, p.count, 'wrong retained set');
      for (const [i, row] of slots.entries()) {
        const retained = p.evidence != null && at(db, 'ranges', p.evidence.ranges, i) !== null;
        assert.equal(retained, kept.has(i), 'wrong retained slot');
        if (!retained) continue;
        assert.equal(row.kind, 'SourceSpan');
        const src = sources.get(row.path);
        assert(
          excerpt(db, p.evidence, i).equals(src.subarray(row.startByte, row.endByteExclusive)),
          'wrong retained bytes',
        );
        excerpts++;
      }
    }
    function assessment(i) {
      const row = read('assessments', i);
      if (active) same(mapBody(row, local), cov);
      assessments.push([ordinal(p, i, 'assessments'), mapBody(row, ref)]);
    }
    if (active) for (let i = 0; i < p.vectors.assessments[0]; i++) assessment(i);
    else for (const i of part.cut.coverage) assessment(i);
    if (active) for (const stream of [rows, links, cov]) assert(stream.next().done);
  }
  assert.equal(relations.length, replay.work.relations);
  relations.sort(byRank);
  const body = {
    schemaVersion: m.schemaVersion,
    analysisMode: m.analysisMode,
    ontology: m.ontology,
    sourceRevisionId: decode.publicId(resolve(null, m.primary)),
    records: members.sort(byRank).map((r) => r[1]),
    associations: relations.map((r) => r[1]),
    contexts: [],
    coverage: assessments.sort(byRank).map((r) => r[1]),
    provenance: { runs: [run], associations: relations.map((r) => r[2]) },
  };
  plan.metrics.excerpts = excerpts;
  return { body: I.freeze(body), locations };
}
module.exports = { Counts, account, slice };
