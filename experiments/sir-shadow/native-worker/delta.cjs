'use strict';
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { fingerprint, stamp } = require('../qualification/reference/identity.cjs');
const { inventory } = require('../integration/inventory.cjs');

const equal = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// An ordered lane is a sequence of slices of the immutable base or the new
// literal rows. Keep JSON spelling, multiplicity and reconciliation order.
// Most inputs share all rows by reference. Index only after the first move.
function describeLane(before, after) {
  const rows = [],
    slices = [];
  let next = 0,
    moved;
  for (const row of after) {
    let i = next;
    if (!equal(before[i], row)) {
      if (next < before.length && !moved) {
        moved = new Map();
        for (let j = next; j < before.length; j++) {
          const key = hash('sha256', JSON.stringify(before[j]));
          if (!moved.has(key)) moved.set(key, []);
          moved.get(key).push(j);
        }
      }
      i = moved?.get(hash('sha256', JSON.stringify(row)))?.find((k) => equal(before[k], row));
    }
    const literal = i === undefined;
    if (literal) i = rows.push(row) - 1;
    else next = i + 1;
    const last = slices.at(-1);
    if (last && last[0] === literal && last[1] + last[2] === i) last[2]++;
    else slices.push([literal, i, 1]);
  }
  return { rows, slices };
}
function replayLane(before, delta) {
  const out = [];
  for (const [literal, start, length] of delta.slices) {
    const lane = literal ? delta.rows : before;
    assert(
      typeof literal === 'boolean' &&
        Number.isSafeInteger(start) &&
        start >= 0 &&
        Number.isSafeInteger(length) &&
        length > 0 &&
        start + length <= lane.length,
      'invalid slice',
    );
    for (let i = 0; i < length; i++) out.push(lane[start + i]);
  }
  return out;
}
function retainedProof(entries) {
  const ids = new Set();
  const rows = [];
  for (const { spanId, revisionId, origin, span, bytes, excerptSha256 } of entries) {
    assert(!ids.has(spanId), 'duplicate span');
    ids.add(spanId);
    assert.equal(span.id, spanId);
    assert.equal(span.endByteExclusive - span.startByte, bytes.byteLength);
    assert.equal(hash('sha256', bytes), excerptSha256);
    const {
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    } = span;
    rows.push([
      spanId,
      revisionId,
      origin.repository,
      origin.revision,
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
      excerptSha256,
    ]);
  }
  rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return fingerprint(rows);
}
function verifyRetained(expected, entries, extraIds) {
  assert.deepEqual(
    retainedProof(entries.filter((x) => !extraIds.has(x.spanId))),
    expected,
    'retained bytes or locations changed',
  );
  return entries
    .filter((x) => extraIds.has(x.spanId))
    .map(({ spanId, bytes, excerptSha256 }) => ({
      spanId,
      data: Buffer.from(bytes).toString('base64'),
      excerptSha256,
    }));
}
function lanes(s) {
  const {
    records,
    associations,
    contexts,
    coverage,
    provenance: { facts, associations: links },
  } = s;
  return { records, associations, contexts, coverage, facts, links };
}
function header(s) {
  const { snapshotId, records, associations, contexts, coverage, provenance, ...meta } = s;
  return meta;
}
// Staging changes the TypeScript producer input identity. Only its explicit
// provenance references can be substituted for the structural receipt check.
function structuralStamp(base, run) {
  const [original] = base.provenance.runs;
  assert.equal(base.provenance.runs.length, 1);
  assert.equal(original.producer, run.producer);
  assert.equal(original.producerVersion, run.producerVersion);
  function* mapped(rows) {
    for (const row of rows)
      yield {
        ...row,
        supports: row.supports.map((s) => {
          assert.equal(s.runId, original.id);
          return { ...s, runId: run.id };
        }),
      };
  }
  const parts = lanes(base);
  if (original.id !== run.id) {
    parts.facts = mapped(parts.facts);
    parts.links = mapped(parts.links);
  }
  const digests = Object.fromEntries(
    Object.entries({ ...parts, runs: [run] }).map(([k, rows]) => [k, fingerprint(rows)]),
  );
  return stamp(header(base), digests);
}

function delta(base, snapshot, retained, stage) {
  const pin = stage.pin;
  assert.equal(snapshot.sourceRevisionId, pin.origin.id);
  assert.equal(base.sourceRevisionId, pin.origin.id);
  assert.equal(structuralStamp(base, pin.run), pin.ordered, 'compact structural content differs');
  assert.deepEqual(snapshot.provenance.runs[0], base.provenance.runs[0]);
  assert.equal(retained.snapshotId, snapshot.snapshotId);
  const source = lanes(base),
    parts = lanes(snapshot);
  const plan = Object.fromEntries(
    Object.entries(parts).map(([k, rows]) => [k, describeLane(source[k], rows)]),
  );
  const entries = retained.entries();
  const extraIds = new Set(
    plan.records.rows.filter((r) => r.kind === 'SourceSpan').map((r) => r.id),
  );
  const extraBytes = verifyRetained(stage.retained, entries, extraIds);
  const proof = retainedProof(entries);
  const ticks = inventory(snapshot);
  const result = {
    structural: base.snapshotId,
    header: header(snapshot),
    plan,
    runs: snapshot.provenance.runs,
    extraBytes,
    proof,
    ticks,
  };
  // A bounded reader must refuse a change it cannot correctly represent.
  // Keep the durable recipe independent of that decision.
  result.readable = readable(source, result, base);
  return result;
}
function readable(source, delta, base) {
  const p = delta.plan;
  if (!equal(delta.header, header(base))) return false;
  for (const [k, d] of Object.entries(p)) {
    let cursor = 0;
    // Reconciliation can permute established assertions. Validate a disjoint
    // cover of the base by ordinal. Replay retains the actual published order.
    const ranges = d.slices.filter(([literal]) => !literal);
    if (k === 'facts') ranges.sort((a, b) => a[1] - b[1]);
    for (const [literal, start, len] of ranges) {
      if (literal) continue;
      if (start !== cursor) return false;
      cursor += len;
    }
    if (cursor !== source[k].length) return false;
  }
  if (p.associations.rows.length || p.contexts.rows.length || p.links.rows.length) return false;
  const added = p.records.rows;
  const ids = new Set(added.map((x) => x.id));
  return (
    ids.size === added.length &&
    added.every((r) => ['AnalysisGap', 'SourceSpan', 'System'].includes(r.kind)) &&
    p.facts.rows.every((r) => ids.has(r.subjectId)) &&
    p.coverage.rows.every((r) => r.analysis === 'semantics') &&
    delta.extraBytes.length === added.filter((r) => r.kind === 'SourceSpan').length
  );
}
function restorePublished(base, p) {
  const { structural, header, plan, runs, ticks } = p.delta;
  assert.equal(base.snapshotId, structural);
  const input = lanes(base);
  const rows = Object.fromEntries(
    Object.entries(input).map(([k, lane]) => [k, replayLane(lane, plan[k])]),
  );
  const { records, associations, contexts, coverage, facts, links } = rows;
  const s = {
    ...header,
    records,
    associations,
    contexts,
    coverage,
    provenance: { runs, facts, associations: links },
    snapshotId: p.snapshot,
  };
  assert.deepEqual(inventory(s), ticks);
  return s;
}
module.exports = {
  readable,
  delta,
  describeLane,
  replayLane,
  retainedProof,
  verifyRetained,
  restorePublished,
  structuralStamp,
};
