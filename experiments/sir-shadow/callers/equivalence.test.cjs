'use strict';
const test = require('node:test');
const { app, assert, clock, TS } = require('../qualification/reference/baseline/env.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { InMemoryStructureFacts } = app('@narys/projection/in-memory-structure-facts');
const { DirectCallers } = app('@narys/projection/engine');
const { fragment } = require('./page.cjs');
const { append } = require('./replay.cjs');
const { compare } = require('./qualify.cjs');

function example() {
  const files = [
    {
      path: 'src/work.ts',
      bytes: Buffer.from(`
    export function scale(n: number) { return n * 2; }
    export function use(n:number){
      if(n<0) return scale(scale(n));
      return [${Array.from({ length: 11 }, (_, i) => 'scale(n + ' + i + ')').join(',')}];
    }
    export function shadow(scale:(x:number)=>number){ return scale(4); }
    export function other(){ return scale(2); }
  `),
    },
  ];
  return new TS()
    .extract({
      files,
      origin: { repository: 'example/history', revision: 'a'.repeat(40) },
      inventoryPaths: files.map((f) => f.path),
      startedAt: clock,
    })
    .candidate();
}

test('split callers, enclosing invocations and unrelated same-name references agree with the full engine', async () => {
  const snapshot = example();
  const targetId = snapshot.records.find(
    (r) => r.kind === 'Callable' && r.callableName === 'scale',
  ).id;
  const query = { targetId, snapshotId: snapshot.snapshotId, context: { kind: 'contextless' } };
  const expected = DirectCallers.project(snapshot, query);
  assert.deepEqual(
    expected.callers.map((c) => c.sites.length).sort((a, b) => a - b),
    [1, 13],
  );
  assert(
    expected.callers.some((c) =>
      c.sites.some((s) => s.contributions.some((r) => r.qualifierIds.length)),
    ),
  );
  const keys = expected.callers.flatMap((c) => c.sites.map((s) => [c.id, s.id]));
  for (const limit of [1, 2, 3, 7, 8]) {
    const callers = [];
    let next;
    do {
      const c = budget({}),
        full = new InMemoryStructureFacts(snapshot, c);
      const reader = {
        snapshot: full.snapshot,
        ...Object.fromEntries(
          ['records', 'callableRoots', 'associations', 'provenance'].map((method) => [
            method,
            full[method].bind(full),
          ]),
        ),
        incomingCalls() {
          assert.fail('unbounded inverse read');
        },
        callerWindow(target, after, count) {
          assert.equal(target, targetId);
          const start = after ? keys.findIndex((k) => k[1] === after[1]) + 1 : 0;
          const rows = keys.slice(start, start + count);
          return { rows, next: start + count < keys.length ? rows.at(-1) : undefined };
        },
      };
      const r = await fragment(reader, { ...query, limit }, next, c);
      assert.equal(r.kind, 'ready', r.reason);
      next = r.value.next;
      append(callers, r.value.groups);
      assert(callers.flatMap((g) => g.sites).length <= keys.length);
      if (!next) assert.deepEqual({ ...r.value.target, callers }, expected);
    } while (next);
  }
});

test('a window preserves distinct binding modalities and still advances past an unsupported site', async () => {
  // Projection-level mutation only. No admission claim for the extra binding.
  const snapshot = structuredClone(example());
  const binding = snapshot.records.find((r) => r.kind === 'TargetBinding');
  const site = snapshot.records.find(
    (r) => r.kind === 'CallSite' && r.applicableBindingIds.includes(binding.id),
  );
  const other = {
    ...binding,
    id: 'urn:narys:sir:record:' + 'f'.repeat(64),
    bindingLevel: 'implementation',
  };
  site.applicableBindingIds.push(other.id);
  snapshot.records.push(other);
  const proof = snapshot.provenance.facts.find((r) => r.subjectId === binding.id);
  snapshot.provenance.facts.push({ ...proof, subjectId: other.id });
  const query = {
    targetId: binding.callableId,
    snapshotId: snapshot.snapshotId,
    context: { kind: 'contextless' },
    limit: 1,
  };
  const rows = [[site.callerId, site.id]];
  async function load() {
    const c = budget({}),
      full = new InMemoryStructureFacts(snapshot, c);
    const reader = {
      snapshot: full.snapshot,
      ...Object.fromEntries(
        ['records', 'callableRoots', 'associations', 'provenance'].map((method) => [
          method,
          full[method].bind(full),
        ]),
      ),
      callerWindow: () => ({ rows, next: rows[0] }),
    };
    const got = await fragment(reader, query, undefined, c);
    assert.equal(got.kind, 'ready');
    assert.deepEqual(got.value.next, rows[0]);
    return got.value.groups.flatMap((g) => g.sites);
  }
  const expected = DirectCallers.project(snapshot, query)
    .callers.flatMap((g) => g.sites)
    .filter((s) => s.id === site.id);
  assert.deepEqual(expected[0].contributions.map((r) => r.modality).sort(), [
    'declared-target',
    'possible-implementation',
  ]);
  assert.deepEqual(await load(), expected);
  snapshot.provenance.facts = snapshot.provenance.facts.filter((f) => f.subjectId !== site.id);
  assert.deepEqual(await load(), []);
});

test('wrong references do not contribute a matching candidate, duplicate bindings contribute once', () => {
  const { collector, windowOf } = require('./directory.cjs');
  const shard = '0'.repeat(64),
    origin = '1'.repeat(64);
  const id = (i) => 'urn:narys:sir:record:' + String(i).padStart(64, '0');
  const c = collector();
  const view = {
    find: (key) => ({
      kind: 'TargetBinding',
      referenceId: { s: shard, i: key.endsWith(':3') ? 2 : 1 },
      callableId: 21,
    }),
    decode: { publicId: (key) => id(key.split(':')[1]) },
  };
  const db = {
    counts: {},
    put(type, rows) {
      this.counts[type] = { bytes: 1 };
      this.rows = rows;
      return origin;
    },
    get() {
      return this.rows;
    },
  };
  try {
    for (const [i, refs] of [
      [4, [1, 2, 3]],
      [5, [3]],
      [6, []],
    ]) {
      c.observe(
        view,
        shard,
        {
          kind: 'CallSite',
          targetReferenceId: 1,
          callerId: 0,
          applicableBindingIds: refs.map((i) => ({ s: origin, i })),
        },
        id(i),
      );
    }
    const { root } = c.finish(db);
    assert.equal(root.count, 1);
    assert.deepEqual(windowOf(db, root, id(21), undefined, 1, budget({})).rows, [[id(0), id(4)]]);
  } finally {
    c.close();
  }
});

test('evidence drift, omitted windows and resource overruns fail qualification', () => {
  const direct = {
    candidates: 2,
    callers: 1,
    sites: 2,
    evidence: 2,
    order: 'k',
    response: 'r',
    citations: 'c',
  };
  const ref = { id: '0', n: 0, plan: { snapshotId: 's', callee: 't' }, direct };
  const cost = {
    statements: 30,
    rows: 100,
    bytes: 1000,
    items: 21,
    blocks: 22,
    decoded: 1234,
    elapsedMs: 10,
  };
  const actual = { id: 0, n: 0, snapshotId: 's', targetId: 't', pages: [cost, cost], ...direct };
  compare(ref, actual, 1);
  for (const change of [
    { evidence: 1 },
    { citations: 'other' },
    { sites: 1 },
    { response: 'changed' },
    { order: 'different' },
    { pages: [cost] },
    { pages: [cost, { ...cost, statements: 401 }] },
  ])
    assert.throws(() => compare(ref, { ...actual, ...change }, 1));
});
