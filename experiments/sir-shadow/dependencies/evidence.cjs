'use strict';
const { worker, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { changes } = require('../qualification/reference/directory.cjs');
const { all, at } = require('../qualification/reference/blocks.cjs');
const { address } = require('../qualification/reference/addresses.cjs');
const { PinnedEvidence, EvidenceRevisions } = worker(
  '@narys/semantic-model/domain/source-evidence',
);

const shard = (path) => hash(JSON.stringify(['file', path]));

// One obligation only. The signed directory establishes membership. Prove that
// every stored excerpt in it is the corresponding authorized source slice.
// A change to either the file descriptor OR the acquired input invalidates it.
function verifyRanges(view, source, x, prior) {
  const { db, m } = view;
  const before = db.reads;
  const context = hash(
    JSON.stringify([
      m.repository,
      m.primary,
      m.schemaVersion,
      m.ontology,
      m.policy,
      m.registry,
      m.producer,
      m.version,
      m.analysisMode,
    ]),
  );
  const previous = prior?.context === context ? prior : undefined;
  const files = new Tree(db, 'files'),
    inputs = new Tree(db, 'inputs');
  const proofs = new Map(previous?.proofs);
  const dirty = new Map();
  for (const [key, , next] of changes(files, previous?.files, m.files)) dirty.set(key, next);
  if (previous) {
    for (const [, left, right] of changes(inputs, previous.inputs, m.inputs)) {
      if (left && right && left[0] === right[0] && left[1] === right[1]) continue;
      for (const row of [left, right]) {
        if (!row) continue;
        const key = shard(row[0]);
        if (!dirty.has(key)) dirty.set(key, files.find(m.files, key));
      }
    }
  }
  const bytes = new Map(x.files.map((f) => [f.path, f.bytes]));
  const pinned = new PinnedEvidence(EvidenceRevisions.create(x.origin, []), {
    read: (origin, path) =>
      origin.repository === x.origin.repository && origin.revision === x.origin.revision
        ? bytes.get(path)
        : undefined,
  });
  let checked = 0,
    removed = 0;
  for (const [key, next] of dirty) {
    const existed = proofs.delete(key);
    if (!next) {
      if (existed) removed++;
      continue;
    }
    const part = db.get('file', next);
    let count = 0;
    if (part.evidence) {
      assert.equal(part.evidence.ranges[0], part.members[0]);
      let i = 0;
      for (const range of all(db, 'ranges', part.evidence.ranges)) {
        const slot = i++;
        if (range === null) continue;
        const id = address(key, slot);
        const span = view.decode.record(id, at(db, 'members', part.members, slot));
        assert.equal(span.kind, 'SourceSpan');
        assert.equal(span.revisionId, source.id);
        assert.equal(shard(span.path), key);
        pinned.verify(x.origin, span);
        assert(
          view
            .excerpt(id)
            .equals(bytes.get(span.path).subarray(span.startByte, span.endByteExclusive)),
          'incorrect compact excerpt',
        );
        count++;
      }
      assert.equal(i, part.members[0]);
    }
    proofs.set(key, count);
    checked += count;
  }
  let total = 0;
  for (const n of proofs.values()) total += n;
  return {
    state: { context, proofs, files: m.files, inputs: m.inputs },
    metrics: {
      checked,
      reused: total - checked,
      total,
      removed,
      shards: proofs.size,
      visited: dirty.size,
      blocks: db.reads - before,
    },
  };
}
module.exports = { verifyRanges };
