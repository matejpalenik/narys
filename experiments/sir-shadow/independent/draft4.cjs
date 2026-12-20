'use strict';
const assert = require('node:assert/strict');

// StructuralKnowledge.assemble emits these four keys before records. Stay
// explicit about the schema and fail closed on a changed header. Everything
// after the header still flows through the frozen streaming serializer.
function metadata(meta) {
  const { schemaVersion, sourceRevisionId, analysisMode, ontology, run, ...extra } = meta;
  assert.equal(schemaVersion, '0.1.0-draft.4');
  assert.deepEqual(extra, {});
  assert(typeof sourceRevisionId === 'string' && sourceRevisionId.length > 0);
  assert(typeof analysisMode === 'string' && analysisMode.length > 0);
  assert(ontology && typeof ontology === 'object' && !Array.isArray(ontology));
  assert(run && typeof run === 'object');
  return { schemaVersion, sourceRevisionId, analysisMode, ontology, run };
}

// The independent trial preloads this adapter in the export child only.
// Like capture.cjs, it leaves the hash-pinned historical code on disk.
// Validation must finish and the session must seal before the reducer
// loads. Both the reducer and the prefix check then see the same header.
if (process.argv[1] === require.resolve('../cross-repository/shadow.cjs') && process.argv[3]) {
  const provider = require('../qualification/reference/lanes.cjs');
  const reducer = require.resolve('../qualification/reference/reduce.cjs');
  const original = provider.lanes;
  provider.lanes = (view, input) => {
    const rows = original(view, input);
    if (!require.cache[reducer]) return rows;
    return { ...rows, meta: metadata(rows.meta) };
  };
}
module.exports = { metadata };
