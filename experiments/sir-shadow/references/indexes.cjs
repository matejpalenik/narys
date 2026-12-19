'use strict';
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { at, all, vector, Blocks } = require('../qualification/reference/blocks.cjs');
const { address, resolve, decoder } = require('../qualification/reference/addresses.cjs');
const { I, app, hash } = require('../qualification/reference/baseline/env.cjs');
const { boundaryKinds } = app('@narys/projection/structural-projection-read');
const { open } = require('../qualification/reference/reader.cjs');
const format = 'reference-directory/2';
const tag = (key) => Number.parseInt(key.slice(0, 8), 16);
const group = (kind) =>
  kind === 'SourceModule' ? 'modules' : boundaryKinds.includes(kind) ? 'overview' : undefined;

// Replay the typed identity grammar in a private domain. Only the revision
// atoms change. Literals, source coordinates, discriminators and dependency
// endpoints are preserved. These keys never enter the canonical SIR.
function keys(view, control) {
  const normalized = decoder(
    { repository: view.origin.repository, revision: 'private/lookup/2' },
    view.find,
    {
      maxMemo: 32768,
      onIdentity() {
        control?.charge('items', 1);
      },
    },
  );
  function row(lane, shard, slot, data) {
    const label = address(shard, slot);
    if (lane === 0) return data ? normalized.fromPage(label, data) : normalized.publicId(label);
    const [link] = data ?? at(view.db, 'relations', view.file(shard).relations, slot);
    return I.associationId(
      link.kind,
      normalized.publicId(resolve(shard, link.sourceId)),
      normalized.publicId(resolve(shard, link.targetId)),
    );
  }
  return (lane, shard, slot, data) =>
    hash(JSON.stringify([format, lane, row(lane, shard, slot, data)]));
}

const pageSize = 256;
function pack(db, rows) {
  const directory = [];
  let n = 0,
    bytes = Buffer.alloc(pageSize * 8);
  function flush() {
    const last = bytes.readUInt32BE((n - 1) * 8);
    directory.push([last, db.put(format + '/points', bytes.subarray(0, 8 * n).toString('base64'))]);
    n = 0;
  }
  for (const { prefix, slot } of rows) {
    bytes.writeUInt32BE(prefix, n * 8);
    bytes.writeUInt32BE(slot, n * 8 + 4);
    if (++n === pageSize) flush();
  }
  if (n) flush();
  return directory.length <= 8 ? directory : { pages: vector(db, format + '/ranges', directory) };
}
function* candidates(db, desc, key, control) {
  const prefix = tag(key),
    n = desc.pages ? desc.pages[0] : desc.length;
  const block = (i) => (desc.pages ? at(db, format + '/ranges', desc.pages, i) : desc[i]);
  let lo = 0,
    hi = n;
  while (lo < hi) {
    control.charge('items', 1);
    const m = (lo + hi) >>> 1;
    if (block(m)[0] < prefix) lo = m + 1;
    else hi = m;
  }
  for (let i = lo; i < n; i++) {
    const [last, digest] = block(i);
    const b = Buffer.from(db.get(format + '/points', digest), 'base64');
    assert(b.length > 0 && b.length <= pageSize * 8 && b.length % 8 === 0);
    let l = 0,
      h = b.length / 8;
    while (l < h) {
      control.charge('items', 1);
      const mid = (l + h) >>> 1;
      if (b.readUInt32BE(mid * 8) < prefix) l = mid + 1;
      else h = mid;
    }
    for (let j = l * 8; j < b.length; j += 8) {
      control.charge('items', 1);
      if (b.readUInt32BE(j) !== prefix) return;
      yield b.readUInt32BE(j + 4);
    }
    if (last > prefix) break;
  }
}

// Exclusive successor on the persisted hexadecimal radix tree. Never load a
// sibling subtree before the cursor or materialize all remaining keys.
function* successor(tree, root, after = '', depth = 0) {
  const [branch, rows] = tree.get(root);
  if (!branch) {
    for (const pair of rows) if (pair[0] > after) yield pair;
    return;
  }
  const prefix = after[depth] ?? '';
  for (const [ch, h] of rows)
    if (ch >= prefix) yield* successor(tree, h, ch === prefix ? after : '', depth + 1);
}
const tree = (db, name) => new Tree(db, format + '/' + name);

function assemble(db, view) {
  const stable = keys(view);
  const files = [],
    catalogs = { modules: [], overview: [] };
  const scratch = new DatabaseSync('');
  let count = 0,
    scratchBytes = 0;
  try {
    scratch.exec(
      'PRAGMA cache_size=-8192;PRAGMA temp_store=FILE;CREATE TABLE points(prefix INTEGER,slot INTEGER,PRIMARY KEY(prefix,slot)) WITHOUT ROWID;BEGIN',
    );
    const add = scratch.prepare('INSERT INTO points VALUES (?,?)');
    const rows = scratch.prepare('SELECT prefix,slot FROM points ORDER BY prefix,slot');
    const reset = scratch.prepare('DELETE FROM points');
    for (const [shard, file] of view.files()) {
      const ranges = [];
      for (const [lane, kind] of ['members', 'relations'].entries()) {
        let slot = 0;
        for (const entry of all(view.db, kind, file[kind])) {
          const key = stable(lane, shard, slot, entry);
          const target = lane === 0 && group(entry.kind);
          if (target) catalogs[target].push([key, [shard, slot]]);
          add.run(tag(key), slot++);
        }
        count += slot;
        ranges.push(pack(db, rows.iterate()));
        reset.run();
      }
      files.push([shard, ranges]);
    }
    scratch.exec('COMMIT');
    scratchBytes = scratch
      .prepare('SELECT page_size * page_count n FROM pragma_page_size,pragma_page_count')
      .get().n;
  } finally {
    scratch.close();
  }
  const root = { files: tree(db, 'files').build(files) };
  for (const [name, sorted] of Object.entries(catalogs)) root[name] = tree(db, name).build(sorted);
  return { root, count, scratchBytes };
}

function build(directory, archive, pin, identity, expected, prior) {
  const start = performance.now();
  const db = new Blocks(directory, true),
    view = open(archive, pin.index);
  try {
    assert.deepEqual(view.grant, pin);
    assert.equal(view.origin.repository, identity.repository);
    assert.equal(view.origin.revision, identity.revision);
    const domain = hash(
      JSON.stringify([
        format,
        identity.workspaceId,
        identity.repository,
        pin.implementation,
        pin.profile,
        view.m.policy,
        view.m.registry,
        view.m.producer,
        view.m.version,
        view.m.files,
      ]),
    );
    db.begin();
    const old = prior && db.get(format, prior);
    const reused = old?.domain === domain;
    const built = reused
      ? { root: old.root, count: old.count, scratchBytes: 0 }
      : assemble(db, view);
    assert.equal(built.count, expected);
    const { root, count, scratchBytes } = built;
    const anchor = db.put(format, { domain, identity, pin, root, count });
    db.commit();
    const counts = Object.entries(db.counts);
    return {
      anchor,
      root,
      count,
      scratchBytes,
      reused,
      archiveReads: view.db.reads,
      dataBlocks: counts.reduce((n, [k, v]) => n + (k === format ? 0 : v.added), 0),
      manifestBytes: db.counts[format].bytes,
      addedBytes: counts.reduce((n, [, v]) => n + v.bytes, 0),
      ms: performance.now() - start,
    };
  } finally {
    view.db.close();
    db.close();
  }
}
module.exports = { format, group, keys, tree, build, pack, candidates, successor };
