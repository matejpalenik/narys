'use strict';
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { SourceBindingPolicy } = app('@narys/semantic-model/domain/source-binding-policy');
const { StructureReadError } = app('@narys/projection/structural-projection-read');

// The offline verifier admits only isolated additions with no new links.
// Never translate an arbitrary record or use a structural ID as a public alias.
function augment(reader, p, c) {
  const runs = new Map(p.runs.map((r) => [r.id, r]));
  const extraById = new Map([...p.gaps, ...(p.records ?? [])].map((g) => [g.id, g]));
  assert.equal(reader.snapshot.snapshotId, p.base);
  const { snapshot } = p.target;
  const existing = (ids) => ids.filter((id) => !extraById.has(id));
  function added(rows) {
    if (rows.length) {
      c.charge('rows', rows.length);
      c.charge('bytes', Buffer.byteLength(JSON.stringify(rows)));
    }
    return rows;
  }
  function rewrite(row) {
    return {
      ...row,
      supports: row.supports.map((s) => {
        assert.equal(s.runId, p.originalRun);
        return { ...s, runId: p.runs[0].id };
      }),
    };
  }
  return {
    ...reader,
    snapshot,
    async records(ids) {
      const rows = await reader.records(existing(ids));
      const extra = [...new Set(ids)]
        .filter((id) => extraById.has(id))
        .map((id) => extraById.get(id));
      return [...rows, ...added(extra)];
    },
    async coverage(ids) {
      const subjects = new Set(ids);
      return [
        ...(await reader.coverage(existing(ids))),
        ...added(p.coverage.filter((z) => subjects.has(z.subjectId))),
      ];
    },
    orderedRecords(page) {
      if (page.kinds.includes('AnalysisGap')) throw new StructureReadError('outside-pilot');
      const ids = (p.records ?? [])
        .filter((r) => page.kinds.includes(r.kind) && r.id > (page.after ?? ''))
        .map((r) => r.id);
      const base = reader.orderedRecords(page);
      if (!ids.length) return base;
      c.charge('items', ids.length);
      return Promise.resolve(base).then((rows) => [...rows, ...ids].sort().slice(0, page.limit));
    },
    associations(q) {
      const endpointIds = existing(q.endpointIds);
      const oppositeIds = q.oppositeIds && existing(q.oppositeIds);
      if (!endpointIds.length || oppositeIds?.length === 0) return [];
      return reader.associations({ ...q, endpointIds, ...(oppositeIds && { oppositeIds }) });
    },
    orderedTargets(q) {
      return extraById.has(q.sourceId) ? [] : reader.orderedTargets(q);
    },
    roles(ids) {
      return reader.roles(existing(ids));
    },
    sourceBindingPolicy() {
      return SourceBindingPolicy.fromRuns(p.runs);
    },
    async provenance({ subjectIds, associationIds }) {
      const base = await reader.provenance({ subjectIds: existing(subjectIds), associationIds });
      const subjects = new Set(subjectIds);
      const extra = p.facts.filter((f) => subjects.has(f.subjectId));
      for (const f of extra)
        for (const s of f.supports) c.charge('items', 1 + s.evidenceIds.length);
      const facts = [...base.facts.map(rewrite), ...added(extra)];
      const associations = base.associations.map(rewrite);
      const ids = new Set();
      for (const x of [...facts, ...associations]) for (const s of x.supports) ids.add(s.runId);
      return {
        facts,
        associations,
        runs: [...ids].map((id) => {
          assert(runs.has(id));
          return runs.get(id);
        }),
      };
    },
  };
}
module.exports = { augment };
