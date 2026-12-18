"use strict";
const { assert, SirDraft } = require("./env.cjs");
const { hex } = require("./store.cjs");
function inputRows(input) {
  const docs = new Map(input.files.map((f) => [f.path, hex(f.bytes)]));
  assert.equal(docs.size, input.files.length);
  let seen = 0;
  const rows = input.inventoryPaths.map((path) => {
    if (docs.has(path)) seen++;
    return [hex(path), [path, docs.get(path) ?? null]];
  });
  assert.equal(seen, docs.size);
  return rows;
}
function exportDraft(body, snapshotId) {
  const draft = SirDraft.deterministic(body);
  assert.equal(draft.candidate().snapshotId, snapshotId);
  return draft;
}
module.exports = { inputRows, exportDraft };
