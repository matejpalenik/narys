'use strict';
const { I, worker, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const {
  must,
  mapBody,
  policy,
  registry,
} = require('../qualification/reference/baseline/codec.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { inputRows } = require('../qualification/reference/baseline/native.cjs');
const { directories } = require('../qualification/reference/edges.cjs');
const { width, vector, at } = require('../qualification/reference/blocks.cjs');
const { encodeFor, relative } = require('../qualification/reference/addresses.cjs');
const { terms } = require('../qualification/reference/bridge.cjs');
const { evidence } = require('../qualification/reference/evidence.cjs');
const { PinnedEvidence, EvidenceRevisions } = worker(
  '@narys/semantic-model/domain/source-evidence',
);
const { distinct, layout } = require('./layout.cjs');
const { Contributions, join } = require('./edges.cjs');
const { publishedClaims, inverse } = terms();

function emitter(ctx, p) {
  const { db, scratch, origin, tokens, find, files, lookup, verifier, stats } = ctx;
  p.dependencies = new Map();
  const get = (id, support = false) => {
    const pos = find(id);
    if (pos.f !== p.f && (support || !p.dependencies.has(id)))
      p.dependencies.set(id, { ...pos, support });
    return pos;
  };
  const codec = encodeFor(
    p.s,
    { get, has: (id) => /^urn:narys:sir:record:/.test(id) && !!get(id) },
    origin,
    tokens,
  );
  const edges = new Contributions(scratch, inverse, (id) => get(id));
  const cites = new Map();
  function cite(f, i) {
    if (!cites.has(f)) cites.set(f, new Set());
    cites.get(f).add(i);
  }
  function evidenceOf(pos) {
    const row = at(db, 'members', files[pos.f].vectors.members, pos.i);
    return row.evidenceIds.map((r) => {
      const target =
        typeof r === 'number' ? { f: pos.f, s: pos.s, i: r } : { ...r, f: must(lookup, r.s).f };
      cite(target.f, target.i);
      return target;
    });
  }
  const pages = [];
  let page = [],
    n = 0;
  for (const row of distinct(scratch, p, 'members')) {
    const pos = get(row.id);
    assert(pos.f === p.f && pos.i === n++);
    if (row.kind === 'SourceSpan') {
      assert.equal(row.path, p.path);
      assert.equal(row.revisionId, ctx.meta.sourceRevisionId);
      verifier.verify(origin, row);
      stats.verified++;
    }
    const local = codec.record(row);
    if (publishedClaims.has(row.kind))
      for (const id of row.evidenceIds) {
        const target = get(id);
        cite(target.f, target.i);
      }
    edges.member(row, pos);
    page.push(local);
    if (page.length === width) {
      pages.push(db.put('members', page));
      page = [];
    }
  }
  if (page.length) pages.push(db.put('members', page));
  assert.equal(n, p.n);
  stats.encoded += p.n;
  p.vectors = { members: directories(db, 'members', n, pages) };
  edges.finish();
  // Association supports require current evidence from both endpoints.
  // Emit every member vector before touching any association.
  return () => {
    const relations = [],
      assessments = [];
    for (const a of distinct(scratch, p, 'relations')) {
      assert.equal(a.id, I.associationId(a.kind, a.sourceId, a.targetId));
      const ids = new Map();
      for (const pos of [get(a.sourceId, true), get(a.targetId, true)]) {
        for (const target of evidenceOf(pos))
          ids.set([target.f, target.i].join('/'), relative(p.s, target));
      }
      const support = {
        associationId: null,
        supports: [{ runId: null, basis: 'deterministic', evidenceIds: [...ids.values()] }],
      };
      edges.relation(a, relations.length);
      relations.push([mapBody({ ...a, id: null }, codec.local), support]);
    }
    for (const a of distinct(scratch, p, 'assessments')) {
      const pos = get(a.subjectId);
      if (a.status === 'complete') assert(!a.gapIds.length);
      if (a.status === 'partial') assert(a.gapIds.length);
      for (const id of a.gapIds) {
        const gap = get(id, true);
        const row = at(db, 'members', files[gap.f].vectors.members, gap.i);
        assert.equal(row.kind, 'AnalysisGap');
        assert.deepEqual(row.subjectId, relative(gap.s, pos));
      }
      assessments.push(mapBody(a, codec.local));
    }
    p.vectors.relations = vector(db, 'relations', relations);
    p.vectors.assessments = vector(db, 'assessments', assessments);
    p.contributions = edges.finish();
    p.citations = [...cites].map(([f, set]) => [f, scratch.store([...set])]);
  };
}

function retain(ctx, previous) {
  const { db, files, scratch, bytes, stats } = ctx;
  for (const part of files) if (part) part.incoming = [];
  for (const p of files)
    if (p)
      for (const [f, id] of p.citations) {
        files[f].incoming.push(id);
        scratch.live.add(id);
      }
  for (const p of files)
    if (p) {
      const key = hash(JSON.stringify([p.vectors.members, p.incoming]));
      const prev = previous[p.f];
      p.retentionKey = key;
      if (prev?.retentionKey === key) {
        p.evidence = prev.evidence;
        p.count = prev.count;
        continue;
      }
      const slots = new Set();
      for (const id of p.incoming) for (const i of scratch.read(id)) slots.add(i);
      const spans = [],
        source = bytes.get(p.path);
      // Reference retention sorts tied ranges by their file-local ordinal.
      for (const i of [...slots].sort((a, b) => a - b)) {
        const row = at(db, 'members', p.vectors.members, i);
        assert.equal(row.kind, 'SourceSpan');
        const { startByte: start, endByteExclusive: end } = row;
        spans.push({ i, start, end, digest: hash(source.subarray(start, end)) });
      }
      stats.excerpts += spans.length;
      p.count = spans.length;
      p.evidence = evidence(db, { spans, members: { length: p.n } }, source);
    }
}

function compose(db, scratch, x, result, previous, stats, scratchFile) {
  const { meta, origin, pages, tokens } = result;
  const { schemaVersion, analysisMode, ontology, run } = meta;
  assert.equal(schemaVersion, '0.1.0-draft.4');
  assert.equal(analysisMode, 'repository-static');
  assert(run.producer === 'typescript' && run.startedAt === x.startedAt);
  const bytes = new Map(x.files.map((f) => [f.path, f.bytes]));
  const verifier = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
    read: (o, p) =>
      o.revision === origin.revision && o.repository === origin.repository
        ? bytes.get(p)
        : undefined,
  });
  const scheduled = layout(scratch, pages, previous, stats);
  const { files, dirty, find, order } = scheduled;
  const ctx = { ...scheduled, db, scratch, stats, tokens, verifier, bytes, origin, meta };
  const { s, i } = find(meta.sourceRevisionId);
  const pending = [];
  for (const f of dirty) pending.push(emitter(ctx, files[f]));
  for (const finish of pending) finish();
  stats.rebuilt = dirty.size;
  retain(ctx, previous);
  const types = join(db, scratch, files, previous, stats, scratchFile);
  let logical = 0,
    unique = 0;
  const rows = [];
  for (const p of files)
    if (p) {
      logical += p.evidence?.logical ?? 0;
      unique += p.evidence?.unique ?? 0;
      stats.retained += p.count;
      const desc = { ...p.vectors, edges: p.edge.vector, evidence: p.evidence };
      rows.push([p.s, db.put('file', desc)]);
    }
  const m = {
    policy,
    registry,
    repository: x.origin.repository,
    schemaVersion,
    analysisMode,
    ontology,
    producer: run.producer,
    version: run.producerVersion,
    workspaceRoots: x.workspaceRoots ?? [],
    primary: { s, i },
    files: new Tree(db, 'files').build(rows),
    inputs: new Tree(db, 'inputs').build(inputRows(x)),
    types,
    order: Object.fromEntries(Object.entries(order).map(([k, v]) => [k, vector(db, 'order', v)])),
    logical,
    unique,
  };
  return { root: db.put('manifest', m), m, files };
}
module.exports = { compose };
