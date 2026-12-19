'use strict';
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

// Keep the unmodified exporter observable. The second stream only moves
// sourceRevisionId to its position in StructuralKnowledge.assemble.
function comparePrefix(file, header, emit) {
  const { schemaVersion, sourceRevisionId, analysisMode, ontology, ...rest } = header;
  assert.deepEqual(rest, {});
  const prefix = (h) => Buffer.from(JSON.stringify(h).slice(0, -1) + ',"records":[');
  const raw = prefix(header),
    producer = prefix({ schemaVersion, sourceRevisionId, analysisMode, ontology });
  const original = createHash('sha256'),
    adapted = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const first = Buffer.alloc(raw.length);
    assert.equal(fs.readSync(fd, first), first.length);
    assert(first.equals(raw), 'unexpected wire prefix');
    assert.equal(producer.length, raw.length);
    original.update(first);
    adapted.update(producer);
    emit?.(producer);
    const chunk = Buffer.alloc(262144);
    for (let n; (n = fs.readSync(fd, chunk)) !== 0;) {
      original.update(chunk.subarray(0, n));
      adapted.update(chunk.subarray(0, n));
      emit?.(chunk.subarray(0, n));
    }
    return {
      original: original.digest('hex'),
      producerOrder: adapted.digest('hex'),
      prefixBytes: raw.length,
    };
  } finally {
    fs.closeSync(fd);
  }
}
module.exports = { comparePrefix };
