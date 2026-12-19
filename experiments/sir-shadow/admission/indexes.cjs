'use strict';
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { assemble } = require('../qualification/reference/activate.cjs');
const { all } = require('../qualification/reference/blocks.cjs');
const { terms } = require('../qualification/reference/bridge.cjs');
const { dbOpen } = require('../qualification/reference/ledger.cjs');
const { Edges } = require('../qualification/reference/edges.cjs');
const { Contributions, join } = require('../assembly/edges.cjs');
const { inverse } = terms();

// This is a read-only database. Blocks.put checks the exact encoded bytes
// on a hit. It must never repair missing pages in the candidate.
function checking(db) {
  const sink = Object.create(db);
  sink.insert = {
    run() {
      throw Error('missing derived block');
    },
  };
  return sink;
}

// Assign positions from the independent producer, after the reference
// inspector has compared all ordered lanes. Never take a position, dependency
// set, dirty flag or prior success from the writer.
function locate(view, body, scratch) {
  const files = [],
    byShard = new Map(),
    slots = new Map();
  for (const [s, part] of view.files()) {
    const f = scratch.file(s).f;
    const item = {
      f,
      s,
      n: part.members[0],
      part,
      ranks: { members: [], relations: [], assessments: [] },
    };
    assert(!files[f] && item.n > 0, 'empty or duplicate owner');
    files[f] = item;
    byShard.set(s, item);
  }
  const spans = new Map();
  for (const r of body.records) if (r.kind === 'SourceSpan') spans.set(r.id, r.path);
  const owners = new Map();
  const fileFor = (r) => {
    const path =
      r.kind === 'SourceSpan' ? r.path : r.evidenceIds.length ? spans.get(r.evidenceIds[0]) : null;
    assert(path !== undefined, 'unknown evidence owner');
    if (!owners.has(path)) owners.set(path, byShard.get(hash(JSON.stringify(['file', path]))));
    return owners.get(path);
  };
  function lookup(id) {
    const position = slots.get(id);
    assert(position, 'absent reference');
    return position;
  }
  for (const [lane, rows] of [
    ['members', body.records],
    ['relations', body.associations],
    ['assessments', body.coverage],
  ]) {
    let begin = 0;
    for (const [s, n] of all(view.db, 'order', view.m.order[lane])) {
      const p = byShard.get(s);
      assert(p && Number.isSafeInteger(n) && n > 0 && begin + n <= rows.length, 'bad order');
      const ranges = p.ranks[lane],
        start = ranges.at(-1)?.end ?? 0;
      ranges.push({ start, end: start + n, begin });
      for (let j = 0; j < n; j++) {
        const row = rows[begin + j];
        if (lane === 'members') {
          assert(fileFor(row) === p && !slots.has(row.id), 'wrong member owner');
          slots.set(row.id, { f: p.f, i: start + j, n: begin + j });
        } else assert.equal(lookup(row.sourceId ?? row.subjectId).f, p.f, 'wrong link owner');
      }
      begin += n;
    }
    assert.equal(begin, rows.length);
    for (const p of files) if (p) assert.equal(p.ranks[lane].at(-1)?.end ?? 0, p.part[lane][0]);
  }
  return { files, lookup };
}

// The control uses the reference global ordinal sorter, independently of
// the incremental contribution cache and relative ordering algorithm.
function full(db, folder, body, files, lookup, stats) {
  const work = dbOpen(folder + '/edges');
  try {
    work.exec('BEGIN');
    const edges = new Edges(db, work, files, inverse, lookup);
    for (const row of body.records) edges.member(row, lookup(row.id));
    for (const [i, row] of body.associations.entries()) edges.relation(row, i);
    edges.flush();
    for (const p of files)
      if (p) {
        p.edge = { vector: edges.file(p) };
        stats.edgeFiles++;
      }
    stats.contributions = edges.total;
    stats.emitters = stats.files;
    stats.members = body.records.length;
    return edges.types();
  } finally {
    work.close();
  }
}

// An emission depends on the compact members and relations (typed local
// positions, including remote slots). A changed position changes the encoded
// input. A change to relative order independently invalidates the target join.
function incremental(db, folder, body, files, lookup, prior, scratch, stats) {
  scratch.db.exec('BEGIN');
  const local = (id) => {
    const { f, i } = lookup(id);
    return { f, i, n: i };
  };
  for (const p of files)
    if (p) {
      p.inputs = hash(JSON.stringify([p.part.members, p.part.relations]));
      const old = prior[p.f];
      if (old?.inputs === p.inputs) {
        p.contributions = old.contributions;
        continue;
      }
      stats.emitters++;
      stats.members += p.n;
      const edges = new Contributions(scratch, inverse, local);
      for (const r of p.ranks.members)
        for (let i = r.start; i < r.end; i++) {
          const row = body.records[r.begin + i - r.start];
          edges.member(row, local(row.id));
        }
      for (const r of p.ranks.relations)
        for (let i = r.start; i < r.end; i++)
          edges.relation(body.associations[r.begin + i - r.start], i);
      p.contributions = edges.finish();
    }
  const result = join(db, scratch, files, prior, stats, folder + '/edges');
  scratch.finish();
  return result;
}

function verify(view, folder, body, indexRoot, generation) {
  const db = checking(view.db);
  const { files, lookup } = locate(view, body, generation.scratch);
  const stats = {
    files: files.filter(Boolean).length,
    emitters: 0,
    members: 0,
    edgeFiles: 0,
    contributions: 0,
  };
  const types = generation.cold
    ? full(db, folder, body, files, lookup, stats)
    : incremental(db, folder, body, files, lookup, generation.files, generation.scratch, stats);
  assert.equal(types, view.m.types, 'wrong type directory');
  for (const p of files) if (p) assert.deepEqual(p.edge.vector, p.part.edges, 'wrong adjacency');
  const postings = { changedFiles: 0, touched: 0, records: 0, relations: 0, coverage: 0, pages: 0 };
  assert.equal(
    assemble(db, view, generation.prior?.idx, postings),
    indexRoot,
    'wrong posting directory',
  );
  generation.files = files;
  return { ...stats, postings };
}
module.exports = { verify };
