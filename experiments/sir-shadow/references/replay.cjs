'use strict';
// A separate process opens already issued snapshots. There is no analysis,
// SQL primary, ordered inventory, or public-ID map on the versioned path.
const { assert, fs, app, log } = require('../qualification/reference/baseline/env.cjs');
const { execute } = require('../qualification/reference/requests.cjs');
const { inspect } = require('../qualification/reference/inspect.cjs');
const { BranchNavigation, WorkflowAccess } = app('@narys/projection/engine');
const { tickets, digest } = require('./tickets.cjs');
const { reader, requested } = require('./reader.cjs');
const { OUTPUT, ARCHIVE } = process.env;
const signer = tickets(fs.readFileSync(OUTPUT + '/secret'));
const file = (i, ext) => OUTPUT + '/' + i + '.' + ext;
const load = (i, ext) => JSON.parse(fs.readFileSync(file(i, ext), 'utf8'));

function measure(observations) {
  const durations = observations.map((s) => s.ms).sort((a, b) => a - b);
  assert(durations.length);
  const costs = ['blocks', 'decoded', 'directoryReads', 'statements', 'items', 'rows', 'bytes'];
  return {
    n: durations.length,
    ms: [0.5, 0.95, 0.99].map((p) => durations[Math.ceil(p * durations.length) - 1]),
    max: Object.fromEntries(costs.map((k) => [k, Math.max(...observations.map((s) => s[k]))])),
  };
}
function invoke({ q, label }, identity) {
  if (label === 'inspector') {
    const origin = { repository: identity.repository, revision: identity.revision };
    // Ground truth for the independent source comparison in inspect().
    const source = {
      read(o, name) {
        assert.deepEqual(o, origin);
        return fs.readFileSync(OUTPUT + '/sources/' + digest([o, name]));
      },
    };
    return async (facts, c, retained) => ({
      kind: 'ready',
      value: await inspect(facts, c, q, { origin, source, retained }),
    });
  }
  if (label === 'BranchNavigation') return (facts, c) => BranchNavigation.read(facts, q, c);
  if (label === 'WorkflowAccess') return (facts, c) => WorkflowAccess.read(facts, q, c);
  return async (facts, c) => (await execute(facts, c, q)).res;
}
async function historical(api, identity, cases) {
  const ready = [],
    upgrades = [],
    jobs = [];
  let refused = 0,
    absent = 0,
    migrated = 0,
    association = 0,
    catalog = 0;
  for (const entry of cases) {
    const { q, label, status } = entry;
    const call = invoke(entry, identity);
    if (q.snapshotId !== identity.snapshotId) {
      assert.equal(status, 'primary-only');
      await assert.rejects(api.historical(q, call), /wrong snapshot/);
      refused++;
      continue;
    }
    const { value, stats } = await api.historical(q, call, q.limits);
    assert.equal(digest(value.result), entry.hash, 'legacy ' + label);
    if (status === 'primary-only') {
      assert.equal(value.result.kind, 'failed');
      refused++;
      continue;
    }
    assert.equal(value.result.kind, 'ready');
    ready.push(stats);
    if (label === 'modules' || label === 'overview') {
      catalog++;
      continue;
    }
    const ids = requested(q);
    assert(ids.length > 0);
    const migration = await api.upgrade(ids);
    upgrades.push(migration.stats);
    const missing = migration.value.filter(([, ref]) => !ref).map(([id]) => id);
    if (missing.length) {
      // An absence cannot be encoded as a v2 address. The original, explicit
      // v1 request must have returned exactly the other records.
      assert.equal(label, 'record');
      const found = new Set(value.result.value.map((r) => r.id));
      assert.deepEqual(
        ids.filter((id) => !found.has(id)),
        missing,
      );
      absent++;
      continue;
    }
    migrated += ids.length;
    association += q.associationIds?.length ?? 0;
    jobs.push({ ...entry, refs: migration.value });
  }
  assert(association > 0 && absent === 1);
  return {
    jobs,
    result: {
      matched: measure(ready),
      catalog,
      refused,
      absent,
      migrated,
      association,
      upgrades: measure(upgrades),
    },
  };
}

async function pages(api, expected, kind = 'modules') {
  let cursor, first;
  const delivered = [],
    times = [];
  const pageIds = new Set();
  for (const target of expected.pages) {
    const { value, stats } = await api[kind](expected.limit, cursor);
    times.push(stats);
    assert.equal(value.proof, target.response);
    assert(!pageIds.has(value.pageId));
    pageIds.add(value.pageId);
    assert.equal(digest(value.entries.map((r) => r.entry.recordId)), target.order);
    delivered.push(...value.entries);
    cursor = value.cursor;
    first ??= cursor;
    assert.equal(Boolean(cursor), delivered.length < expected.count);
  }
  assert.equal(delivered.length, expected.count);
  assert.equal(new Set(delivered.map((r) => r.entry.recordId)).size, expected.count);
  if (kind === 'modules') assert(first);
  return { first, delivered, times: measure(times) };
}
async function follow(api, identity, selected) {
  const records = [],
    linked = [];
  const targets = [0, Math.floor(selected.length / 2), selected.length - 1];
  for (const index of targets) {
    const { entry, reference } = selected[index];
    const id = entry.recordId;
    const refs = [[id, reference]];
    const q = { kind: 'record', snapshotId: identity.snapshotId, ids: [id] };
    const one = await api.query(q, refs, invoke({ q }, identity));
    assert.equal(one.value.result.value[0].id, id);
    records.push(one.stats);
    const scope = entry.destinations.find((d) => d.kind === 'structure');
    if (!scope) continue;
    const page = { kind: 'page', scope, limit: 8, snapshotId: identity.snapshotId };
    const next = await api.query(page, refs, invoke({ q: page }, identity));
    assert.equal(next.value.result.kind, 'ready');
    for (const [member, token] of next.value.links.slice(0, 1)) {
      const pick = { ...q, ids: [member] };
      const leaf = await api.query(pick, [[member, token]], invoke({ q: pick }, identity));
      assert.equal(leaf.value.result.value[0].id, member);
      linked.push(leaf.stats);
    }
  }
  return { points: measure(records), linked: linked.length };
}
// Follow only links emitted on this pass. No upgrade or address map.
async function traverse(api, identity, delivered) {
  const stats = [],
    answers = [];
  async function ask(id, ref, request, label) {
    const q = { snapshotId: identity.snapshotId, ...request };
    const job = { q, label };
    const step = await api.query(q, [[id, ref]], invoke(job, identity));
    assert.equal(step.value.result.kind, 'ready', label);
    answers.push({ ...job, hash: digest(step.value.result) });
    stats.push(step.stats);
    return step.value;
  }
  for (const { entry, reference } of delivered.slice(0, 16)) {
    const scope = entry.destinations.find((d) => d.kind === 'structure');
    if (!scope) continue;
    const page = await ask(
      entry.recordId,
      reference,
      { kind: 'page', scope, limit: 8 },
      'structure',
    );
    const member = page.result.value.entries.find((e) => e.node.recordKind === 'Callable');
    if (!member) continue;
    const targetId = member.recordId;
    const ref = page.links.find(([id]) => id === targetId)?.[1];
    assert(ref);
    for (const kind of ['body', 'summary', 'callers'])
      await ask(targetId, ref, { kind, targetId }, kind);
    const detail = await ask(targetId, ref, { kind: 'body', targetId }, 'inspector');
    const selected = detail.result.value;
    assert(selected.length > 0);
    return {
      answers,
      route: {
        requests: measure(stats),
        selected: selected.length,
        verified: selected.filter((row) => row.status === 'verified').length,
      },
    };
  }
  throw Error('no visible callable');
}

async function compareTraversal(api, identity, answers) {
  const stats = [];
  for (const job of answers) {
    const step = await api.historical(job.q, invoke(job, identity));
    assert.equal(digest(step.value.result), job.hash, 'traversal ' + job.label);
    stats.push(step.stats);
  }
  return measure(stats);
}

async function run(api, identity, expected, jobs) {
  const { first, delivered, times } = await pages(api, expected);
  const overview = await pages(api, expected.overview, 'overview');
  const links = await follow(api, identity, delivered);
  const { answers, route } = await traverse(api, identity, delivered);
  const counts = {},
    requests = [];
  let verified = 0;
  for (const job of jobs) {
    try {
      const { value, stats } = await api.query(job.q, job.refs, invoke(job, identity));
      assert.equal(digest(value.result), job.hash, 'different answer');
      if (job.label === 'inspector')
        verified += value.result.value.filter((v) => v.status === 'verified').length;
      counts[job.label] = (counts[job.label] ?? 0) + 1;
      requests.push(stats);
    } catch (error) {
      console.error('operation', job.label, error.reason ?? error.code ?? error.name);
      throw error;
    }
  }
  const order = digest(delivered.map((r) => r.entry.recordId));
  return {
    first,
    delivered,
    answers,
    summary: {
      order,
      route,
      modules: delivered.length,
      pages: times,
      overview: overview.times,
      queries: measure(requests),
      counts,
      verified,
      ...links,
    },
  };
}

async function runPin(index, other) {
  const { cases, pages: expected } = load(index, 'cases');
  const binding = load(index, 'binding'),
    { identity } = binding;
  const options = {
    directory: OUTPUT,
    archive: ARCHIVE,
    signer,
    ...binding,
    authorize: (value) => digest(value) === digest(identity),
  };
  const v1 = await historical(reader(options), identity, cases);
  const first = await run(reader(options), identity, expected, v1.jobs);
  const again = await require('./controls.cjs').isolated(options, (alone) =>
    run(reader(alone), identity, expected, v1.jobs),
  );
  assert.deepEqual(first.answers, again.answers);
  v1.result.route = await compareTraversal(reader(options), identity, first.answers);
  assert.deepEqual(first.delivered, again.delivered);
  assert.equal(first.first, again.first);
  assert.deepEqual(first.summary.counts, again.summary.counts);
  const faults = await require('./controls.cjs').controls(
    options,
    first,
    expected,
    load(other, 'binding'),
    cases,
  );
  // Reopen the exact reference saved by the separate cold process. Compare
  // both the canonical target and the answer following the persisted cursor.
  const previous = load(index, 'visit');
  const api = reader(options);
  assert.equal(first.delivered[0].reference, previous.ref);
  assert.equal(first.delivered[0].entry.recordId, previous.id);
  const next = await api.modules(previous.limit, previous.cursor);
  assert.equal(next.value.proof, previous.proof);
  const q = { kind: 'record', ids: [previous.id], snapshotId: identity.snapshotId };
  const point = await api.query(q, [[previous.id, previous.ref]], invoke({ q }, identity));
  assert.equal(point.value.result.value[0].id, previous.id);
  log({
    index,
    revision: identity.revision,
    snapshotId: identity.snapshotId,
    legacy: v1.result,
    passes: [first.summary, again.summary],
    faults,
    reopened: true,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
async function main() {
  const indices = process.argv.slice(2).map(Number);
  for (const index of indices) await runPin(index, index === 0 ? 1 : 0);
}
main().catch((e) => {
  // Keep source, references, identifiers and opaque tokens out of logs.
  console.error(
    e.name,
    e.reason ?? e.code ?? '',
    e.stack
      ?.split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 8),
  );
  process.exitCode = 1;
});
