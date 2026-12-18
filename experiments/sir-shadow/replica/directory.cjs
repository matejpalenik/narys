'use strict';
const { DatabaseSync } = require('node:sqlite');
const { at, vector } = require('../qualification/reference/blocks.cjs');
const { assert, app } = require('../qualification/reference/baseline/env.cjs');
const { boundaryKinds, StructureReadError } = app('@narys/projection/structural-projection-read');

const catalogs = [...boundaryKinds, 'SourceModule'];
const prefix = (id) => Number.parseInt(id.slice(-64, -56), 16);

// Only the last key and content digest of each page enter the next level.
// Equal prefixes can span a page boundary. Keep looking until a greater
// prefix appears. The native reader checks the entire reconstructed ID.
function pages(db, name, rows, pack, chunk = 512) {
  const entries = [];
  let batch = [];
  function flush() {
    entries.push([batch.at(-1).k, db.put(name, pack(batch))]);
    batch = [];
  }
  for (const row of rows) {
    batch.push(row);
    if (batch.length === chunk) flush();
  }
  if (batch.length) flush();
  return vector(db, name + '/directory', entries);
}

function* seek(db, name, directory, needle, strict) {
  const page = (i) => at(db, name + '/directory', directory, i);
  let lo = 0,
    hi = directory[0];
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2),
      last = page(mid)[0];
    if (last < needle || (strict && last === needle)) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < directory[0]; i++) yield db.get(name, page(i)[1]);
}

// Scratch is a private temporary SQLite file. The durable copy never holds
// the full opaque-ID map in RAM. Only public ordering needs the entire ID.
function build(db, entries, pointRows = 224) {
  assert([224, 512].includes(pointRows));
  const scratch = new DatabaseSync('');
  try {
    scratch.exec(
      'PRAGMA cache_size=-8192; PRAGMA temp_store=FILE; BEGIN; CREATE TABLE p(lane INTEGER,k INTEGER,shard INTEGER,slot INTEGER,PRIMARY KEY(lane,k,shard,slot)) WITHOUT ROWID; CREATE TABLE c(kind TEXT,k TEXT,PRIMARY KEY(kind,k)) WITHOUT ROWID',
    );
    const add = scratch.prepare('INSERT INTO p VALUES(?,?,?,?)');
    const addCatalog = scratch.prepare('INSERT INTO c VALUES(?,?)');
    const shards = new Map();
    let count = 0;
    for (const { lane, id, shard, slot, kind } of entries) {
      if (!shards.has(shard)) shards.set(shard, shards.size);
      add.run(lane, prefix(id), shards.get(shard), slot);
      if (lane === 0 && catalogs.includes(kind)) addCatalog.run(kind, id);
      count++;
    }
    scratch.exec('COMMIT');
    const rows = scratch.prepare('SELECT k,shard,slot FROM p WHERE lane=? ORDER BY k,shard,slot');
    const points = [0, 1].map((lane) =>
      pages(
        db,
        'public-points',
        rows.iterate(lane),
        (batch) => {
          const data = Buffer.alloc(batch.length * 12);
          batch.forEach(({ k, shard, slot }, i) => {
            data.writeUInt32BE(k, 12 * i);
            data.writeUInt32BE(shard, 12 * i + 4);
            data.writeUInt32BE(slot, 12 * i + 8);
          });
          return data.toString('base64');
        },
        pointRows,
      ),
    );
    const ids = scratch.prepare('SELECT k FROM c WHERE kind=? ORDER BY k');
    const ordered = Object.fromEntries(
      catalogs.map((kind) => [
        kind,
        pages(db, 'public-catalog', ids.iterate(kind), (batch) => batch.map((r) => r.k)),
      ]),
    );
    const scratchBytes = scratch
      .prepare('SELECT page_count * page_size AS n FROM pragma_page_count,pragma_page_size')
      .get().n;
    return {
      count,
      scratchBytes,
      root: { points, ordered, shards: vector(db, 'public-shards', [...shards.keys()]) },
    };
  } finally {
    scratch.close();
  }
}

function lookup(db, root, control) {
  const decoded = new Map();
  function* positions(association, id) {
    const tag = prefix(id);
    for (const encoded of seek(db, 'public-points', root.points[Number(association)], tag, false)) {
      let data = decoded.get(encoded);
      if (!data) {
        data = Buffer.from(encoded, 'base64');
        if (decoded.size >= 32) decoded.clear();
        decoded.set(encoded, data);
      }
      assert(data.length % 12 === 0);
      let lo = 0,
        hi = data.length / 12;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (data.readUInt32BE(mid * 12) < tag) lo = mid + 1;
        else hi = mid;
      }
      for (let off = 12 * lo; off < data.length; off += 12) {
        if (data.readUInt32BE(off) !== tag) return;
        control.charge('items', 1);
        yield [
          at(db, 'public-shards', root.shards, data.readUInt32BE(off + 4)),
          data.readUInt32BE(off + 8),
        ];
      }
    }
  }
  function orderedRecords({ kinds, after = '', limit }) {
    control.charge('statements', 1);
    const ids = [];
    for (const kind of new Set(kinds)) {
      if (!catalogs.includes(kind)) throw new StructureReadError('outside-pilot');
      let n = 0;
      next: for (const batch of seek(db, 'public-catalog', root.ordered[kind], after, true)) {
        for (const id of batch)
          if (id > after) {
            control.charge('items', 1);
            ids.push(id);
            if (++n === limit) break next;
          }
      }
    }
    return ids
      .sort()
      .slice(0, limit)
      .map((id) => {
        control.charge('rows', 1);
        control.charge('bytes', Buffer.byteLength(JSON.stringify(id)));
        return id;
      });
  }
  return { positions, orderedRecords };
}
module.exports = { build, lookup };
