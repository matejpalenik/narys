"use strict";
// This process-local instrument runs in a dedicated analysis worker only.
// Observe the IDs already recomputed by SirDraft's mandatory integrity check.
// Never substitute an ID or relax the producer's original validation.
const { I, TS, SirDraft, assert } = require("./baseline/env.cjs");
const { createHash } = require("node:crypto");
const format = "ordinal-handoff/1";
const capacity = (n) => 1 + Math.ceil(n / 0.75);
const tag = (id) => parseInt(id.slice(-64, -56), 16);
function allocate(n) {
  if (!(n >= 0 && n < 2 ** 32 && Number.isSafeInteger(n)))
    throw Error("unsupported ordinal count");
  return { length: n, data: new Uint32Array(2 * capacity(n)) };
}
function insert(table, id, ordinal) {
  const n = table.data.length / 2,
    filter = tag(id);
  let p = filter % n;
  while (table.data[2 * p + 1]) p = (p + 1) % n;
  table.data[2 * p] = filter;
  table.data[2 * p + 1] = ordinal + 1;
}
// Bind the two tables to their exact validated snapshot and ordered lanes.
// The digest is an integrity check for a trusted local worker, not a signature.
function checksum(x) {
  const h = createHash("sha256");
  h.update(
    JSON.stringify([
      x.format,
      x.snapshotId,
      x.repository,
      x.revision,
      x.records.length,
      x.relations.length,
    ]),
  );
  for (const part of [x.records, x.relations]) h.update(part.data);
  return h.digest("hex");
}
function fromAnalyzer(input, invoke = () => new TS().extract(input)) {
  const original = SirDraft.deterministic;
  let packet,
    observedMs = 0,
    origins = 0;
  SirDraft.deterministic = function (body, ...args) {
    if (++origins !== 1) throw Error("unexpected nested draft");
    const start = performance.now();
    const records = allocate(body.records.length),
      relations = allocate(body.associations.length);
    const record = I.recordId,
      relation = I.associationId;
    let nr = 0,
      na = 0;
    I.recordId = function (origin, identity) {
      const result = record.call(this, origin, identity);
      const t = performance.now();
      const next = body.records[nr];
      if (!next || next.id !== result || next.identity !== identity)
        throw Error("record verification order changed");
      insert(records, result, nr++);
      observedMs += performance.now() - t;
      return result;
    };
    I.associationId = function (kind, source, target) {
      const result = relation.call(this, kind, source, target);
      const t = performance.now();
      if (!body.associations[na] || body.associations[na].id !== result)
        throw Error("association verification order changed");
      insert(relations, result, na++);
      observedMs += performance.now() - t;
      return result;
    };
    observedMs += performance.now() - start;
    let d;
    try {
      d = original.call(this, body, ...args);
    } finally {
      I.recordId = record;
      I.associationId = relation;
    }
    const end = performance.now();
    assert.equal(nr, records.length);
    assert.equal(na, relations.length);
    assert(SirDraft.checked(d));
    const snapshotId = d.candidate().snapshotId;
    packet = {
      format,
      snapshotId,
      repository: input.origin.repository,
      revision: input.origin.revision,
      records,
      relations,
    };
    packet.checksum = checksum(packet);
    observedMs += performance.now() - end;
    return d;
  };
  try {
    const draft = invoke();
    assert(packet);
    assert.equal(packet.snapshotId, draft.candidate().snapshotId);
    return { draft, packet, observedMs };
  } finally {
    SirDraft.deterministic = original;
  }
}
module.exports = {
  fromAnalyzer,
  checksum,
  format,
  tag,
  capacity,
  allocate,
  insert,
};
