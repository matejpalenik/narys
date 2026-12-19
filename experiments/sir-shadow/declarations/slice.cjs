'use strict';
const { assert } = require('../qualification/reference/baseline/env.cjs');
const { ordinal } = require('../assembly/layout.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { slot, selected } = require('./store.cjs');

// Keep the existing support, evidence, ordinal and producer comparisons.
// Omitted associations and assessments belong to entire unchanged headers.
const base = adapt(
  '../graph-delta/slice.cjs',
  [
    [
      'const read = (kind, i) => at(db, kind, p.vectors[kind], i);',
      "const read = (kind, i) => kind==='members'?slot(db,p.vectors.members,i):at(db,kind,p.vectors[kind],i);",
    ],
    ['if (active) locations.set(s, slots);', 'locations.set(s, slots);'],
    ['if (active) slots.push(record);', 'slots.push(record);'],
    [
      'else {\n      for (const i of part.cut.declarations)',
      'else if(!plan.headers.has(s)){for(const i of part.visible)member(i);continue;}\n    else {\n      for (const i of part.cut.declarations)',
    ],
    [
      'assert.equal(relations.length, replay.work.relations);',
      'assert.equal(relations.length+plan.metrics.hiddenRelations, replay.work.relations);',
    ],
  ],
  { slot },
);
function slice(view, ...rest) {
  return base.slice(selected(view), ...rest);
}

// Only the seed and fully checked owners establish new totals. For a
// previously proved header remove the exact intrinsic contribution of
// each boundary subject that was actually reopened. Relation supports
// are accounted separately from intrinsic assertions in the schema.
function account(result, plan, replay, batch, previous, locations) {
  if (!plan.next) return;
  const { next, active, headers, metrics } = plan;
  const { records } = result.graph;
  let inherited = 0,
    inheritedRoots = 0,
    spans = 0,
    omitted = 0,
    hiddenCoverage = metrics.hiddenAssessments,
    headerFacts = 0;
  for (const p of replay.files) {
    const part = next.parts.get(p.s);
    const { cut, extra } = part;
    spans += cut.spans;
    const slots = locations?.get(p.s);
    if (active && !active.has(p.s)) {
      const old = previous.parts.get(p.s);
      assert.equal(old.key, part.key);
      assert.equal(old.shared, part.shared);
      part.totals = old.totals;
      const { body, roots, header } = part.totals;
      inheritedRoots += roots;
      inherited += body;
      omitted += p.n - slots.length;
      hiddenCoverage += p.vectors.assessments[0] - cut.coverage.length;
      const visible = slots.reduce((n, r) => n + batch.count(r), 0);
      if (headers.has(p.s)) {
        assert.equal(visible, header, 'changed declaration statements');
      } else {
        assert.equal(slots.length, part.visible.size);
        assert(visible <= header);
        inherited += header - visible;
        headerFacts += header - visible;
      }
      continue;
    }
    let body = 0,
      roots = 0,
      total = 0;
    for (let i = 0; i < p.n; i++) {
      const r = slots ? slots[i] : records[ordinal(p, i)];
      const facts = batch.count(r);
      total += facts;
      if (cut.declarations.has(i) || extra.has(i)) continue;
      body += facts;
      if (r.placement?.kind === 'root') {
        batch.bodyEdge(r);
        body++;
        roots++;
      }
    }
    assert(body <= total);
    part.totals = { body, roots, header: total - body };
  }
  const { work } = replay;
  const { proof } = result;
  assert.equal(omitted + records.length, work.members);
  assert.equal(result.graph.associations.length + metrics.hiddenRelations, work.relations);
  if (!active) {
    assert.equal(proof.verified, spans);
    assert.equal(proof.retained, work.retained);
  } else {
    assert.equal(result.metrics.coverage + hiddenCoverage, work.assessments);
    proof.inventory = {
      records: work.members,
      associations: work.relations,
      coverage: work.assessments,
      verified: spans,
      retained: work.retained,
      facts: proof.current.n + inherited,
    };
  }
  Object.assign(metrics, { omitted, inherited, hiddenCoverage, inheritedRoots, headerFacts });
}
module.exports = { account, slice };
