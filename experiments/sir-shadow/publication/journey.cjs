'use strict';
const { assert, budget, hash, time } = require('./common.cjs');
const { limits, wire } = require('../qualification/reference/requests.cjs');
const { checkSource } = require('./citation.cjs');
const { paired } = require('./service.cjs');

const sortNumbers = (a, b) => a - b;
function distribution(rows, name) {
  const sorted = rows.map((r) => r[name]).sort(sortNumbers);
  return [0.5, 0.95, 0.99].map((p) => sorted[Math.ceil(p * sorted.length) - 1]);
}
const resources = ['statements', 'rows', 'items', 'bytes'];
function summarize(rows) {
  const modules = rows.filter((r) => r.label === 'modules');
  const counts = {};
  for (const { label, status } of rows) {
    const group = (counts[label] ??= { matched: 0, 'primary-only': 0, fallback: 0 });
    group[status]++;
  }
  const max = (fn) => Math.max(...rows.map(fn));
  const sql = (k) => rows.reduce((n, r) => n + (r.stats?.usage[k] ?? 0), 0);
  return {
    counts,
    requests: rows.length,
    primaryMs: distribution(modules, 'baselineMs'),
    pairedMs: distribution(modules, 'totalMs'),
    extraMs: distribution(modules, 'extraMs'),
    combinedMax: Object.fromEntries(resources.map((k) => [k, max((r) => r.combined[k])])),
    combinedOver: rows
      .filter(
        (r) => resources.some((k) => r.combined[k] > limits[k]) || r.totalMs >= limits.timeoutMs,
      )
      .map((r) => r.label),
    maxBlocks: max((r) => r.stats?.blocks ?? 0),
    maxDecoded: max((r) => r.stats?.decoded ?? 0),
    lookups: sql('sql'),
    lookupRows: sql('rows'),
    lookupBytes: sql('sqlBytes'),
  };
}

// Only the controller sees these independent expectations. Choose anchors from
// visible results, never from their source names or the capture's positions.
function expectations(snapshot) {
  const modules = [],
    checks = new Map();
  for (const r of snapshot.records) {
    if (r.kind === 'SourceModule') modules.push(r.id);
    if (['Decision', 'MultiWaySelection', 'Callable'].includes(r.kind) && !checks.has(r.kind))
      checks.set(r.kind, r.id);
  }
  return {
    modules: modules.sort(),
    checks: [...checks],
    association: snapshot.associations[0]?.id,
  };
}

async function journey(api, replica, expected, repeat, source) {
  const { snapshotId } = replica.identity;
  const rows = [],
    delivered = [];
  const initial = { ...api.counters };
  let inspected,
    firstCursor,
    verified = 0,
    unavailable = 0,
    tooLarge = 0,
    bodies = 0;
  async function ask(input, policy = 'matched') {
    const query = { snapshotId, ...input };
    const label = query.scope?.kind ?? query.kind;
    const opts = { issued: Date.now() };
    let baseline, baselineMs, comparison;
    async function alone() {
      const start = time();
      baseline = await api.primary(query, budget({}), opts);
      baselineMs = time() - start;
    }
    if (!repeat) await alone();
    comparison = await paired(api, replica, query, opts);
    if (repeat) await alone();
    const { result, status, stats, primaryMs, totalMs, combined } = comparison;
    assert.deepEqual(result, baseline, 'unstable primary ' + label);
    if (status !== policy)
      console.error(
        'unexpected comparison',
        label,
        status,
        result.kind,
        result.reason ?? '',
        stats?.usage?.miss ?? '',
      );
    assert.equal(status, policy, label);
    assert.equal(result.kind, 'ready');
    rows.push({
      label,
      status,
      stats,
      baselineMs,
      combined,
      totalMs,
      extraMs: totalMs - primaryMs,
    });
    return result.value;
  }
  const overview = await ask({ kind: 'page', scope: { kind: 'overview' } });
  assert(overview.entries.length > 0);
  let cursor;
  const candidates = [];
  do {
    const page = await ask({ kind: 'page', scope: { kind: 'modules' }, cursor });
    assert(page.entries.length > 0 && page.entries.length <= 9);
    for (const e of page.entries) {
      delivered.push(e.recordId);
      if (candidates.length < 16) candidates.push(e);
    }
    assert(delivered.length <= expected.modules.length);
    cursor = page.nextCursor;
    firstCursor ??= cursor;
  } while (cursor);
  assert.deepEqual(delivered, expected.modules, 'v1 page coverage');
  const wanted = new Set([0, Math.floor(delivered.length / 2), delivered.length - 1]);
  for (const index of wanted) {
    const [r] = await ask({ kind: 'record', ids: [delivered[index]] });
    assert.equal(r.id, delivered[index]);
  }
  for (const entry of candidates) {
    const scope = entry.destinations.find((d) => d.kind === 'structure');
    if (!scope) continue;
    const page = await ask({ kind: 'page', scope });
    const member = page.entries.find((e) => e.node.recordKind === 'Callable');
    if (!member) continue;
    const targetId = member.recordId;
    const body = await ask({ kind: 'body', targetId });
    bodies++;
    for (const kind of ['summary', 'callers']) await ask({ kind, targetId });
    if (body.kind === 'exact' && body.view.kind === 'graph') {
      const node = body.view.nodes.find((n) => n.identity === 'primary');
      const edge =
        body.view.edges.find((e) => e.kind === 'control-flow' && e.qualifier?.guardId) ??
        body.view.edges.find((e) => e.kind === 'control-flow');
      const picks = [];
      if (node) picks.push({ kind: 'node', id: node.id, recordId: node.primaryId });
      if (edge) picks.push({ kind: 'edge', id: edge.id, recordId: edge.transitionId });
      for (const { kind, id, recordId } of picks) {
        const [record] = await ask({ kind: 'record', ids: [recordId] });
        assert.equal(record.id, recordId);
        const selection = {
          schemaVersion: body.schemaVersion,
          snapshotId,
          sceneId: body.view.sceneId,
          resultHandle: body.resultHandle,
          selection: { kind, id },
        };
        const info = await ask({
          kind: 'inspect',
          targetId,
          input: wire.inspectorRequest({ ...selection, section: 'overview' }),
        });
        assert.equal(info.resultId, body.resultId);

        const evidenceId = record.evidenceIds[0];
        if (evidenceId) {
          const q = {
            kind: 'source',
            targetId,
            input: wire.inspectorRequest({
              ...selection,
              section: 'source',
              citation: { kind: 'record', recordId },
              evidenceId,
            }),
          };
          const response = await ask(q);
          assert.equal(response.resultId, body.resultId);
          const { location } = response.data;
          assert.equal(location.id, evidenceId);
          assert.equal(location.repositoryIdentifier, replica.identity.repository);
          assert.equal(location.revisionIdentifier, replica.identity.revision);
          const status = checkSource(source, response.data);
          if (status === 'unavailable') unavailable++;
          if (status === 'too-large') tooLarge++;
          if (status === 'verified') {
            inspected ??= { snapshotId, ...q };
            verified++;
          }
        }
      }
    }
    if (bodies === 3) break;
  }
  assert(bodies > 0);
  assert(verified > 0, 'no verified application citation');
  for (const [kind, targetId] of expected.checks)
    await ask({ kind: kind === 'Callable' ? 'workflow' : 'branch', targetId });
  if (expected.association)
    await ask({ kind: 'association', associationIds: [expected.association] }, 'fallback');
  const absent = 'urn:narys:sir:record:' + hash('absent control ' + snapshotId);
  assert.deepEqual(await ask({ kind: 'record', ids: [absent] }, 'fallback'), []);
  const result = {
    ...summarize(rows),
    order: hash(JSON.stringify(delivered)),
    modules: delivered.length,
    bodies,
    verified,
    unavailable,
    tooLarge,
    retained: api.counters.retained - initial.retained,
    registrations: api.counters.registrations - initial.registrations,
  };
  assert.equal(result.retained, verified + tooLarge);
  assert.equal(result.registrations, bodies);
  return { result, firstCursor, inspected };
}
module.exports = { expectations, journey };
