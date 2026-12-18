'use strict';
const { assert } = require('../qualification/reference/baseline/env.cjs');
const { compare } = require('../replica/compare.cjs');

const names = ['complete', 'catalog', 'session', 'shared'];
function measure(rows) {
  const ready = rows.filter((r) => r.status === 'matched');
  const pages = ready
    .filter((r) => r.label === 'modules')
    .map((r) => r.ms)
    .sort((a, b) => a - b);
  const tally = (field) => rows.reduce((n, r) => n + (r.stats?.usage?.[field] ?? 0), 0);
  const max = (fn) => Math.max(0, ...rows.map((r) => fn(r.stats) ?? 0));
  const counts = {},
    misses = {};
  for (const { status, stats } of rows)
    if (status === 'fallback') {
      const k = stats.usage.miss;
      misses[k] = (misses[k] ?? 0) + 1;
    }
  for (const { status, label } of rows) {
    const bucket = (counts[label] ??= { matched: 0, 'primary-only': 0, fallback: 0 });
    bucket[status]++;
  }
  return {
    misses,
    requests: rows.length,
    matched: ready.length,
    primaryOnly: rows.filter((r) => r.status === 'primary-only').length,
    fallback: rows.filter((r) => r.status === 'fallback').length,
    sql: tally('sql'),
    sqlRows: tally('rows'),
    sqlBytes: tally('sqlBytes'),
    hits: tally('hits'),
    evicted: tally('evicted'),
    lookups: tally('lookups'),
    maxBlocks: max((s) => s?.blocks),
    maxDecoded: max((s) => s?.decoded),
    maxRows: max((s) => s?.charges.rows),
    maxBytes: max((s) => s?.charges.bytes),
    maxItems: max((s) => s?.charges.items),
    maxStatements: max((s) => s?.charges.statements),
    modulePages: pages.length,
    moduleMs: [0.5, 0.95, 0.99].map((p) => pages[Math.ceil(pages.length * p) - 1]),
    counts,
  };
}

async function journey(ask, snapshotId, reset) {
  const modules = await ask({ snapshotId, kind: 'page', scope: { kind: 'modules' }, limit: 12 });
  const candidates = modules.value.entries;
  let opened = 0;
  for (const entry of candidates) {
    const scope = entry.destinations.find((d) => d.kind === 'structure');
    if (!scope) continue;
    const page = await ask({ snapshotId, kind: 'page', scope, limit: 12 });
    const callable = page.value.entries.find((e) => e.node.recordKind === 'Callable');
    if (!callable) continue;
    for (const kind of ['body', 'summary', 'callers'])
      await ask({ snapshotId, kind, targetId: callable.recordId });
    if (++opened === 3) break;
  }
  // Obtain a source ID from a delivered page, then repeat with no saved hint.
  const first = await ask({ snapshotId, kind: 'page', scope: { kind: 'modules' }, limit: 2 });
  const id = first.value.entries[0].locations[0].id;
  const record = { snapshotId, kind: 'record', ids: [id] };
  const warm = await ask(record);
  assert.equal(warm.value[0].id, id);
  reset();
  assert.deepEqual(await ask(record), warm);
  return opened;
}

async function replay({ primary, source, complete, catalog, shared, cache }) {
  const reset = () => cache.clear(catalog.identity);
  const passes = [];
  for (const repeat of [0, 1]) {
    reset();
    let data;
    function start() {
      data = Object.fromEntries(names.map((k) => [k, []]));
    }
    function collect() {
      return Object.fromEntries(names.map((k) => [k, measure(data[k])]));
    }
    start();
    const { summary, ask } = await compare(
      complete,
      primary,
      source,
      async (label, request, query, reference) => {
        const { result: authority, ...baseline } = reference;
        data.complete.push({ label, ...baseline });
        const order = repeat ? ['shared', 'session', 'catalog'] : ['catalog', 'session', 'shared'];
        for (const name of order) {
          const reader = name === 'shared' ? shared : catalog;
          const { result, status, stats, ms } = await reader.compare(
            reader.identity,
            () => authority,
            request,
            { query, hints: name === 'session' },
          );
          assert.equal(result, authority);
          if (authority.kind !== 'ready') assert.equal(status, 'primary-only');
          else if (status === 'fallback') {
            assert(stats.usage.miss);
            assert(!['modules', 'overview'].includes(label), 'miss on ordered catalog');
            if (name === 'shared') {
              assert(['provenance', 'record'].includes(label), 'unresolved ' + label);
              if (label === 'record') {
                assert(query.ids.includes(stats.usage.missingId));
                assert(!authority.value.some((r) => r.id === stats.usage.missingId));
              } else assert(query.associationIds.includes(stats.usage.missingId));
              assert.equal(stats.usage.miss, label === 'provenance' ? 'association' : 'record');
            }
          } else assert.equal(status, 'matched', name + ' ' + label + ' ' + status);
          data[name].push({ label, status, ms, stats });
        }
      },
    );
    const fixed = collect();
    reset();
    start();
    const opened = await journey(ask, summary.publicId, reset);
    assert.equal(data.session.at(-2).status, 'matched');
    assert.equal(data.session.at(-1).status, 'fallback');
    assert.equal(data.shared.at(-1).status, 'matched');
    assert.equal(data.catalog.at(-2).status, 'fallback');
    passes.push({ summary, fixed, opened, linked: collect() });
  }
  return passes;
}
module.exports = { replay };
