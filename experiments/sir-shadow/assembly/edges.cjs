'use strict';
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { Edges } = require('../qualification/reference/edges.cjs');
const { dbOpen } = require('../qualification/reference/ledger.cjs');
const { ordinal } = require('./layout.cjs');

// Store each emitter's complete contributions, including its inverse edges.
// Reference mapping and duplicate semantics stay with the original writer.
class Contributions {
  constructor(scratch, inverse, lookup) {
    this.scratch = scratch;
    this.inverse = inverse;
    this.lookup = lookup;
    this.byFile = new Map();
  }
  member(r, pos) {
    Edges.prototype.member.call(this, r, pos);
  }
  relation(r, i) {
    Edges.prototype.relation.call(this, r, i);
  }
  pair(...args) {
    Edges.prototype.pair.apply(this, args);
  }
  add(at, owner, rank, seq, tag, ref, predicate) {
    let target = this.byFile.get(at.f);
    if (!target) this.byFile.set(at.f, (target = { owners: new Set(), pieces: [], rows: [] }));
    target.owners.add(owner.f);
    target.rows.push([
      at.i,
      owner.f,
      owner.i,
      rank,
      seq,
      this.scratch.symbol(tag),
      ref.f,
      ref.i,
      predicate === undefined ? -1 : this.scratch.symbol(predicate),
    ]);
    if (target.rows.length === 4096) this.seal(target);
  }
  seal(target) {
    if (target.rows.length) target.pieces.push(this.scratch.store(target.rows));
    target.rows = [];
  }
  finish() {
    for (const entry of this.byFile.values()) this.seal(entry);
    return this.byFile;
  }
}

// Only relative order within this join affects sorting. Offsets introduced
// by other shards cannot change it. Include both member and relation lanes.
function orderKey(files, owners, lane) {
  const ranges = [];
  for (const f of owners)
    for (const { begin, start, end } of files[f].ranks[lane])
      if (start < end) ranges.push([begin, f, end - start]);
  ranges.sort((a, b) => a[0] - b[0]);
  const rows = [];
  for (const [, f, n] of ranges) {
    if (rows.at(-1)?.[0] === f) rows.at(-1)[1] += n;
    else rows.push([f, n]);
  }
  return rows;
}
function join(db, scratch, files, previous, stats, scratchFile) {
  const work = dbOpen(scratchFile);
  try {
    work.exec('BEGIN');
    const edges = new Edges(db, work, files);
    const incoming = new Map();
    for (const p of files)
      if (p) {
        for (const [to, section] of p.contributions) {
          assert(files[to], 'stale edge recipient');
          if (!incoming.has(to)) incoming.set(to, []);
          incoming.get(to).push([p.f, section]);
        }
      }
    const rebuild = [];
    for (const part of files)
      if (part) {
        const contributors = incoming.get(part.f) ?? [],
          owners = new Set();
        const pieces = contributors.map(([from, { owners: others, pieces }]) => {
          owners.add(from);
          for (const f of others) owners.add(f);
          for (const key of pieces) scratch.live.add(key);
          return [from, pieces];
        });
        const witness = hash(
          JSON.stringify([
            part.n,
            pieces,
            orderKey(files, owners, 'members'),
            orderKey(files, owners, 'relations'),
          ]),
        );
        const prior = previous[part.f]?.edge;
        if (prior?.witness === witness) {
          part.edge = prior;
          continue;
        }
        stats.edgeFiles++;
        rebuild.push(part);
        part.edge = { witness, classes: new Map() };
        for (const [from, { pieces }] of contributors) {
          for (const key of pieces)
            for (const [i, f, j, rank, seq, k, r, l, p] of scratch.read(key)) {
              const order =
                rank === 3
                  ? ordinal(files[from], Math.floor(seq / 1024)) * 1024 + (seq % 1024)
                  : rank === 4
                    ? ordinal(files[from], seq, 'relations')
                    : seq;
              edges.add(
                { f: part.f, i },
                { n: ordinal(files[f], j) },
                rank,
                order,
                scratch.lex[k],
                { f: r, i: l },
                p < 0 ? undefined : scratch.lex[p],
              );
            }
        }
      }
    edges.flush();
    stats.contributions = edges.total;
    for (const part of rebuild) {
      edges.classes.clear();
      part.edge.vector = edges.file(part);
      for (const [iri, rows] of edges.classes) {
        assert(rows.length === 1 && rows[0][0] === part.s);
        part.edge.classes.set(iri, rows[0]);
      }
    }
    edges.classes.clear();
    for (const p of files)
      if (p)
        for (const [iri, row] of p.edge.classes) {
          if (!edges.classes.has(iri)) edges.classes.set(iri, []);
          edges.classes.get(iri).push(row);
        }
    const root = edges.types();
    work.exec('COMMIT');
    return root;
  } finally {
    work.close();
  }
}
module.exports = { Contributions, join };
