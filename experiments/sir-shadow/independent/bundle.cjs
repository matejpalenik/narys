'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { hash, createHash } = require('node:crypto');
const { I } = require('../qualification/reference/baseline/env.cjs');
const { open, sequence } = require('../qualification/reference/reader.cjs');
const { resolve, address } = require('../qualification/reference/addresses.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { binding } = require('../qualification/reference/binding.cjs');
const { build } = require('../replica/directory.cjs');
const { seal } = require('./database.cjs');

// The existing v1 reader takes bare revision-dependent public IDs. Price
// that constraint separately, including ordering, without a primary import.
function* positions(view, callers) {
  for (const [shard, slot, encoded] of sequence(view, 'members')) {
    const id = view.decode.fromPage(address(shard, slot), encoded);
    callers?.observe(view, shard, encoded, id);
    yield {
      lane: 0,
      id,
      shard,
      slot,
      kind: encoded.kind,
    };
  }
  for (const [shard, slot, [edge]] of sequence(view, 'relations')) {
    const ref = (v) => view.decode.publicId(resolve(shard, v));
    yield {
      lane: 1,
      id: I.associationId(edge.kind, ref(edge.sourceId), ref(edge.targetId)),
      shard,
      slot,
    };
  }
}
function directory(view, dir, includeCallers = process.env.NARYS_SHADOW_CALLERS === '1') {
  fs.mkdirSync(dir, { mode: 0o700 });
  const db = new Blocks(dir, true);
  let callers;
  try {
    if (includeCallers) callers = require('../callers/directory.cjs').collector();
    db.begin();
    const result = build(db, positions(view, callers), 224);
    if (callers) {
      const extra = callers.finish(db);
      result.root.callers = extra.root;
      result.scratchBytes += extra.scratchBytes;
      result.callerMetrics = extra.metrics;
    }
    db.commit();
    return result;
  } finally {
    callers?.close();
    db.close();
  }
}
function bundle(lab, id, report, rows, n, cacheDir) {
  const start = performance.now();
  const dir = path.join(lab, 'worker', String(id));
  const view = open(path.join(dir, 'second-build/archive'), n, {
    privateView: true,
    maxMemo: 32768,
  });
  try {
    const wire = rows.wire[n],
      row = rows['first-writer'][n],
      validation = rows.second[n];
    const native = readNative(view.db, n),
      { root, revision, indexRoot, run, m } = native;
    assert.equal(binding(native, n), wire.binding);
    assert.equal(wire.root, root);
    assert.equal(wire.indexRoot, indexRoot);
    assert.equal(wire.revision, revision);
    assert.equal(view.origin.repository, report.repository);
    assert(!m.contexts);
    const origin = view.decode.record(resolve(null, m.primary));
    assert.equal(origin.kind, 'SourceRevision');
    const identity = {
      space: 'w' + id,
      n,
      revision,
      snapshot: wire.proof.snapshotId,
      parent: n ? rows.inputs[n - 1].revision : null,
    };
    const keys = fs.readFileSync(path.join(dir, 'first-build', 'delta-' + n));
    return packBase({
      view,
      identity,
      keys,
      row,
      cacheDir,
      signer: lab,
      start,
      fields: {
        format: 1,
        root,
        indexRoot,
        run,
        origin,
        version: m.schemaVersion,
        release: report.release,
        input: wire.inputScope,
        binding: wire.binding,
        assembly: wire.proof.assembly,
        ordered: wire.proof.ordered,
        evidence: wire.proof.excerpts,
        policy: validation.kind,
        receipt: hash('sha256', JSON.stringify(validation.proof ?? validation.basis)),
      },
      entryCount: wire.proof.lanes.records.n + wire.proof.lanes.associations.n,
    });
  } catch (e) {
    view.db.close();
    throw e;
  }
}

// The caller owns the source view on errors. A successful packet owns
// both handles until the publication transaction has finished or aborted.
function packBase({ view, identity, keys, row, cacheDir, signer, start, fields, entryCount }) {
  let cache;
  try {
    assert.equal(keys.length, row.blocks * 32);
    function* blocks() {
      for (let i = 0; i < keys.length; i += 32) {
        const k = keys.subarray(i, i + 32);
        const { v } = view.db.lookup.get(k);
        yield { k, v };
      }
    }
    const aux = directory(view, cacheDir);
    assert.equal(aux.count, entryCount);
    cache = new Blocks(cacheDir);
    const compat = () => cache.db.prepare('select k,v from blocks order by k').iterate();
    let auxCount = 0;
    const h = createHash('sha256');
    for (const { k } of compat()) {
      h.update(k);
      auxCount++;
    }
    const signed = seal(signer, {
      ...identity,
      ...fields,
      blocks: row.blocks,
      bytes: row.payloadBytes,
      delta: hash('sha256', keys),
      aux: auxCount,
      cacheDelta: h.digest('hex'),
      cache: aux.root,
    });
    return {
      identity,
      signed,
      blocks,
      compat,
      generation: 1,
      metrics: {
        prepareMs: performance.now() - start,
        compatEntries: aux.count,
        callerIndex: aux.callerMetrics,
        scratchBytes: aux.scratchBytes,
        prepareReads: view.db.reads,
      },
      close() {
        cache.close();
        view.db.close();
      },
    };
  } catch (e) {
    cache?.close();
    throw e;
  }
}
module.exports = { bundle, directory, packBase };
