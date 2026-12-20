'use strict';
const assert = require('node:assert/strict');
const { adapt } = require('../receipts/adapter.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { binding } = require('../qualification/reference/binding.cjs');
const { salt } = require('../qualification/reference/directory.cjs');
const { lookup } = require('../replica/directory.cjs');
const { app } = require('../qualification/reference/baseline/env.cjs');
const { StructureReadError } = app('@narys/projection/structural-projection-read');

// Substitute only transports and the authority for the ledger binding.
// The pinned engine, canonical decoder and all traversal budgets are intact.
const { open } = adapt('../qualification/reference/reader.cjs', [
  ['const db = new Blocks(dir);', 'const db=dir.open();'],
  [
    'const native = require("./receipt.cjs").readNative(db, index);',
    'const native=dir.native(db,index);',
  ],
  [': require("./binding.cjs").readGrant(db, index, native);', ': dir.grant;'],
]);
const { load } = adapt('../qualification/reference/routes.cjs', [
  ['assert.equal(ledger(db).lookup(view.root), root);', 'assert.equal(view.grant.root,root);'],
]);
const { connect } = adapt(
  '../qualification/reference/direct.cjs',
  [
    ['const { open, split } = require("./reader.cjs");', 'const {split}=require("./reader.cjs");'],
    ['const { load } = require("./routes.cjs");', ''],
    ['db = new Blocks(dir);', 'db=dir.open();'],
    [
      'if (!seen.has(k)) seen.set(k, view.decode.record(k));',
      `if (!seen.has(k)) {
        if (dir.prefetch) {
          const encoded=view.find(k);
          dir.prefetch(k,encoded.evidenceIds);
          seen.set(k,view.decode.record(k,encoded));
        } else seen.set(k,view.decode.record(k));
      }`,
    ],
  ],
  { open, load },
);
function transport(port, p, measure) {
  assert.equal(p.format, 1);
  const { root, revision, indexRoot, run } = p;
  return {
    grant: { snapshotId: p.snapshot, root: indexRoot },
    native(db, n) {
      assert.equal(n, p.n);
      const m = db.get('manifest', root),
        idx = db.get(salt, indexRoot);
      assert.equal(idx.content, root);
      assert.equal(idx.files, m.files);
      const native = { root, revision, indexRoot, run, m, idx };
      assert.equal(binding(native, n), p.binding);
      return native;
    },
    open(aux = false) {
      return {
        cache: new Map(),
        decoded: 0,
        weight: 0,
        reads: 0,
        byteReads: 0,
        lookup: { get: (k) => port.get(p, k, aux) },
        get: Blocks.prototype.get,
        onFetch: measure,
        close() {},
      };
    },
  };
}
function read(port, p, control) {
  const total = { blocks: 0, decodedBytes: 0, aux: 0 };
  function meter(type, n) {
    total.blocks++;
    total.decodedBytes += n;
    if (total.blocks > 8192 || total.decodedBytes > 128 * 1024 * 1024)
      throw new StructureReadError('reader-limit');
    control.charge('items', 0);
  }
  const dir = transport(port, p, meter);
  const batch = port.many ? require('../network/plan.cjs').session(port, p, control) : undefined;
  if (port.evidence && batch) dir.prefetch = batch.evidence;
  const native = dir.native;
  dir.native = (db, n) => {
    batch?.prime(db);
    return native(db, n);
  };
  const openDB = dir.open;
  dir.open = (aux = false) => {
    const db = openDB(aux);
    const get = db.lookup.get;
    db.lookup.get = (k) => {
      control.charge('statements', 1);
      const row = get(k);
      control.charge('rows', 1);
      control.charge('bytes', row.v.byteLength);
      return row;
    };
    // The direct reader installs its own counter. Count its blocks along
    // with every byte fetched for v1 compatibility against the same caps.
    let extra;
    Object.defineProperty(db, 'onFetch', {
      set: (f) => {
        extra = f;
      },
      get: () => (t, n, v) => {
        meter(t, n);
        if (aux) total.aux++;
        extra?.(t, n, v);
      },
    });
    batch?.attach(db, aux);
    return db;
  };
  const db = dir.open(true),
    compat = lookup(db, p.cache, control);
  const handle = connect(
    dir,
    dir,
    {
      index: p.n,
      revision: p.revision,
      content: p.root,
      root: p.indexRoot,
      snapshotId: p.snapshot,
    },
    control,
    { compat: { bind: () => compat.positions } },
  );
  const { reader } = handle;
  assert.equal(reader.snapshot.sourceRevisionId, p.origin.id);
  assert.equal(reader.snapshot.schemaVersion, p.version);
  assert.equal(handle.origin.repository, p.origin.repositoryIdentifier);
  assert.equal(handle.origin.revision, p.origin.revisionIdentifier);
  const exposed = {
    ...reader,
    orderedRecords: compat.orderedRecords,
    ...(p.cache.callers && {
      callerWindow: (target, after, limit) =>
        require('../callers/directory.cjs').windowOf(
          db,
          p.cache.callers,
          target,
          after,
          limit,
          control,
        ),
    }),
  };
  return {
    ...handle,
    reader: batch ? batch.wrap(exposed, handle.locator) : exposed,
    stats: () => ({
      ...batch?.stats,
      ...handle.stats(),
      ...total,
      compressed: db.byteReads + handle.stats().compressed,
    }),
  };
}
module.exports = { read, open, transport, connect };
