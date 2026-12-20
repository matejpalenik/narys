'use strict';
// Reference process only. No index code, compact archive or database.
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { hash } = require('node:crypto');
const { DirectCallers } = app('@narys/projection/engine');
const { digest } = require('../independent/journey.cjs');
function control(s, source, plan, baseline) {
  const before = performance.now();
  const result = DirectCallers.project(s, {
    snapshotId: s.snapshotId,
    targetId: plan.callee,
    context: { kind: 'contextless' },
  });
  const response = digest({ kind: 'ready', value: result });
  if (baseline.hash) assert.equal(response, baseline.hash);
  const candidates = [];
  const bindings = new Map(
    s.records
      .filter((r) => r.kind === 'TargetBinding' && r.callableId === plan.callee)
      .map((r) => [r.id, r.referenceId]),
  );
  for (const r of s.records) {
    if (
      r.kind === 'CallSite' &&
      r.callerId &&
      r.applicableBindingIds.some((b) => bindings.get(b) === r.targetReferenceId)
    )
      candidates.push([r.callerId, r.id]);
  }
  candidates.sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  const sites = result.callers.flatMap((c) => c.sites);
  const contributions = sites.flatMap((c) => c.contributions);
  const evidence = sites.flatMap((c) => c.evidenceIds);
  const needed = new Set(evidence);
  const spans = new Map(
    s.records.filter((r) => r.kind === 'SourceSpan' && needed.has(r.id)).map((r) => [r.id, r]),
  );
  const origin = s.records.find((r) => r.id === s.sourceRevisionId);
  assert.equal(origin.kind, 'SourceRevision');
  const citations = evidence.map((id) => {
    const span = spans.get(id);
    assert(span);
    assert.equal(span.revisionId, origin.id);
    const file = source.read(
      { repository: origin.repositoryIdentifier, revision: origin.revisionIdentifier },
      span.path,
    );
    assert.equal(hash('sha256', file), span.fileSha256);
    const { startByte, endByteExclusive } = span;
    assert(0 <= startByte && startByte <= endByteExclusive && endByteExclusive <= file.length);
    return [digest(span), hash('sha256', file.subarray(startByte, endByteExclusive))];
  });
  return {
    response,
    candidates: candidates.length,
    order: digest(candidates),
    sites: sites.length,
    callers: result.callers.length,
    evidence: evidence.length,
    citations: digest(citations),
    contributions: contributions.length,
    bindings: contributions.flatMap((c) => c.witness.bindingIds).length,
    qualifiers: contributions.flatMap((c) => c.qualifierIds).length,
    bases: contributions.flatMap((c) => c.supportBases).length,
    operations: result.callers.flatMap((c) => c.operations).length,
    controlMs: performance.now() - before,
  };
}
module.exports = { control };
