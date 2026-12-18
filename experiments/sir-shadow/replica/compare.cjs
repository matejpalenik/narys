'use strict';
const { app, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { execute, budget } = require('../qualification/reference/requests.cjs');
const { inspect } = require('../qualification/reference/inspect.cjs');
const { workload } = require('../qualification/reference/workload.cjs');
const { BranchNavigation, WorkflowAccess } = app('@narys/projection/engine');
const { oracle } = require('./oracle.cjs');

async function compare(replica, primary, source, onQuery) {
  const canonical = oracle(primary, source);
  const snapshot = primary.serialize();
  const { identity } = replica;
  const origin = { repository: identity.repository, revision: identity.revision };
  const samples = [];
  let citations = 0;
  const ref = new Map();
  async function run(label, request, limits = {}) {
    const b = budget(limits);
    const result = await replica.compare(identity, () => canonical(b, request), request);
    assert.equal(
      result.status,
      result.result.kind === 'failed' ? 'primary-only' : 'matched',
      label + ' ' + result.status,
    );
    const { stats, ms, status } = result;
    samples.push({
      label,
      ms,
      status,
      blocks: stats?.blocks,
      directoryReads: stats?.directoryReads,
      statements: stats?.charges.statements,
    });
    await onQuery?.(label, request, limits, result);
    return result.result;
  }
  async function ask(q) {
    const res = await run(
      q.kind === 'page' ? q.scope.kind : q.kind,
      async (reader, c) => (await execute(reader, c, q)).res,
      q,
    );
    if (
      res.kind === 'ready' &&
      res.value?.kind === 'graph' &&
      ['body', 'architecture'].includes(q.kind)
    ) {
      const answer = await run(
        'inspector',
        async (reader, c, retained) => ({
          kind: 'ready',
          value: await inspect(reader, c, q, { retained, origin, source }),
        }),
        q,
      );
      citations += answer.value.filter((v) => v.status === 'verified').length;
    }
    return res;
  }
  await workload(snapshot, ask);
  for (const rec of snapshot.records) {
    if (!['Decision', 'MultiWaySelection', 'Callable'].includes(rec.kind) || ref.has(rec.kind))
      continue;
    const fn = rec.kind === 'Callable' ? WorkflowAccess : BranchNavigation;
    const q = {
      snapshotId: snapshot.snapshotId,
      context: { kind: 'contextless' },
      targetId: rec.id,
    };
    const outcome = await run(fn.name, (reader, c) => fn.read(reader, q, c), q);
    if (outcome.kind === 'ready') ref.set(rec.kind, outcome.kind);
  }
  assert(ref.has('Decision') && ref.has('Callable') && ref.has('MultiWaySelection'));
  const ordered = snapshot.records
    .filter((r) => r.kind === 'SourceModule')
    .map((r) => r.id)
    .sort();
  let cursor, first;
  const all = [];
  do {
    const query = {
      kind: 'page',
      snapshotId: snapshot.snapshotId,
      scope: { kind: 'modules' },
      limit: ordered.length > 12 ? 12 : 2,
      ...(cursor && { cursor }),
    };
    const page = await ask(query);
    assert.equal(page.kind, 'ready');
    for (const e of page.value.entries) {
      assert(e.locations.length);
      all.push(e.recordId);
    }
    assert(all.length <= ordered.length);
    cursor = page.value.nextCursor;
    first ??= cursor;
  } while (cursor);
  assert.deepEqual(all, ordered);
  assert(citations > 0);
  const delivered = samples.filter((r) => r.status === 'matched');
  const pages = delivered.filter((r) => r.label === 'modules');
  const max = (rows, k) => Math.max(...rows.map((s) => s[k]));
  const times = pages.map((s) => s.ms).sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(times.length * p) - 1];
  const summary = {
    queries: samples.length,
    matched: delivered.length,
    primaryOnly: samples.length - delivered.length,
    verified: citations,
    maxBlocks: max(delivered, 'blocks'),
    maxStatements: max(delivered, 'statements'),
    orderedModules: all.length,
    modulePages: pages.length,
    moduleReads: max(pages, 'blocks'),
    moduleP50: percentile(0.5),
    moduleP95: percentile(0.95),
    moduleP99: percentile(0.99),
    publicId: snapshot.snapshotId,
    order: hash(JSON.stringify(all)),
  };
  return { summary, first, ask };
}
module.exports = { compare };
