'use strict';
const { test } = require('node:test');
const {
  fs,
  path,
  assert,
  clock,
  hash,
  app,
} = require('../qualification/reference/baseline/env.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { all, vector } = require('../qualification/reference/blocks.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { release } = require('../reuse/scope.cjs');
const { Builder } = require('../assembly/build.cjs');
const { Session: Complete } = require('../admission/session.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { Session, select, moduleCount } = require('./session.cjs');
const fc = app('fast-check');

// Run all prior mixed-page tests. Change only the session under test.
const { fixture, change } = adapt(
  '../graph-delta/session.test.cjs',
  [
    ["\nconst { Session } = require('./session.cjs');", ''],
    ['const { fixture, change } = adapt(', 'const { fixture, change } = module.exports = adapt('],
  ],
  { Session },
);
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(process.env.OUTPUT, 'compact-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
}

test('reopen whole resolution chains and only the cited terminal and support slots', () => {
  // 0 is the revision, 1 an independently required global owner.
  // Slot 0 has two supporters, slot 1 is a nonterminal, 4 an incoming span.
  const owner = fc.integer({ min: 1, max: 9 });
  const edge = fc.tuple(owner, owner, fc.constantFrom(0, 1, 4));
  fc.assert(
    fc.property(
      fc.array(edge, { maxLength: 45 }),
      fc.uniqueArray(owner, { minLength: 1, maxLength: 3 }),
      (edges, dirty) => {
        const files = Array.from({ length: 10 }, (_, s) => ({ s, dependencies: [] }));
        const parts = new Map(
          files.map(({ s }) => [
            s,
            {
              key: s,
              extra: new Set([4]),
              cut: { graph: { global: s === 1, ends: new Map([[0, [2, 3]]]) } },
            },
          ]),
        );
        const before = new Map(files.map(({ s }) => [s, { key: dirty.includes(s) ? -1 : s }]));
        const expected = new Set([0, 1, ...dirty]);
        for (const [a, b, i] of edges) {
          files[a].dependencies.push({ s: b, i });
          if (dirty.includes(b)) expected.add(a);
        }
        // Compute a fixed point by repeated edge sweeps, independent of visit order.
        for (let n = 0; n < files.length; n++)
          for (const [a, b, i] of edges)
            if (i === 1 && (expected.has(a) || expected.has(b))) {
              expected.add(a);
              expected.add(b);
            }
        const plan = { next: { parts }, metrics: {}, active: new Set(dirty) };
        const got = select(plan, files, { parts: before }, { s: 0, i: 0 });
        assert.deepEqual(got, expected);
        for (const [s, part] of parts) {
          const visible = new Set();
          for (const [a, b, i] of edges)
            if (b === s && expected.has(a) && !expected.has(b))
              for (const slot of i === 0 ? [0, 2, 3] : [4]) visible.add(slot);
          assert.deepEqual(part.visible, visible);
        }
      },
    ),
    { seed: 78126, numRuns: 500 },
  );
});

test('reject ambiguous module ownership even across skipped files', () => {
  const keys = (...paths) =>
    new Map(paths.map((path, i) => [i, { cut: { graph: { modules: [path] } } }]));
  assert.equal(moduleCount(keys('a.ts', 'b.ts')), 2);
  assert.equal(moduleCount(keys('a.ts', 'b.ts', 'a.ts')), null);
  assert.equal(moduleCount(keys('x.ts', null)), null);
});

test('a different valid span in an unchanged declaration fails full and incremental verification', async (t) => {
  const { dir, a, b, gate } = fixture(t);
  const seed = open(dir, 0, { privateView: true });
  const old = new Map([...seed.files()].map(([s, p]) => [s, p.members[2]]));
  seed.db.close();
  change(dir, 1, (db, n) => {
    const tree = new Tree(db, 'files'),
      files = [...tree.all(n.m.files)];
    for (const entry of files) {
      const p = structuredClone(db.get('file', entry[1]));
      if (old.get(entry[0]) !== p.members[2]) continue;
      const rows = structuredClone([...all(db, 'members', p.members)]);
      if (!rows.some((r) => r.kind === 'SourceSpan' && r.path === 'decision.ts')) continue;
      const callable = rows.find((r) => r.kind === 'Callable');
      const other = rows.findIndex(
        (r, i) => r.kind === 'SourceSpan' && !callable.evidenceIds.includes(i),
      );
      assert(other >= 0 && callable.evidenceIds.length > 0);
      callable.evidenceIds[0] = other;
      p.members = vector(db, 'members', rows);
      entry[1] = db.put('file', p);
      n.m.files = tree.build(files);
      return;
    }
    assert.fail('requires an unchanged declaration');
  });
  const full = new Complete({
    workspace: 'test',
    generation: '1',
    authorize: () => true,
    cold: true,
    dir,
    scratch: scratch(t),
  });
  t.after(() => full.close());
  const incremental = gate();
  for (const session of [full, incremental]) {
    await session.validate(0, a);
    await assert.rejects(session.validate(1, b), /derivation mismatch records/);
    await assert.rejects(session.validate(1, b), /closed/);
  }
  assert.throws(() => incremental.seal(), /closed/);
});

const options = { workspace: 'test', generation: 'declarations', authorize: () => true };
function inputs() {
  const files = {
    'model.ts': 'export interface Point { coordinate: number }',
    'first.ts': "export { Point } from './model';",
    'second.ts': "export { Point } from './first';",
    'consumer.ts': "import type { Point } from './second'; export type Axis=Point;",
    'other.ts': "import type { Point } from './model'; export type Count=Point;",
    'local.ts': "import { fee } from './provider'; export function total() { return fee(); }",
    'unrelated.ts': 'export function twice(n:number){return 2*n;}',
    'independent.ts': 'export type Text=string;',
  };
  const rows = [];
  const step = () =>
    rows.push({
      origin: {
        repository: 'example/cartography',
        revision: hash('version ' + rows.length).slice(0, 40),
      },
      startedAt: clock,
      workspaceRoots: [],
      inventoryPaths: Object.keys(files),
      files: Object.entries(files).map(([path, value]) => ({ path, bytes: Buffer.from(value) })),
    });
  step();
  const original = files['model.ts'];
  files['model.ts'] = original.replace('number', 'string');
  step();
  files['provider.ts'] = 'export function fee(){return 7;}';
  step();
  delete files['provider.ts'];
  step();
  files['model.ts'] = original;
  step();
  step();
  return rows;
}
async function stage(t, Writer, rows) {
  const w = new Writer(scratch(t), { ...options, environment: await release() });
  try {
    for (const input of rows) w.add(input);
  } finally {
    w.close();
  }
  return w.dir;
}

test('a split directory cannot substitute for an original compressed page at the same logical root', async (t) => {
  const { Builder: SplitWriter } = require('../declarations/builder.cjs');
  const [a] = inputs();
  const dir = await stage(t, SplitWriter, [a]);
  const s = new Session({ ...options, dir, scratch: scratch(t) });
  t.after(() => s.close());
  await assert.rejects(s.validate(0, a), /decompress|zstd|Unknown frame descriptor/i);
  assert.throws(() => s.seal(), /closed/);
});

test('shared re-exports, missing target, addition, deletion, reversion and rebind match fresh full checks', async (t) => {
  const rows = inputs();
  const dir = await stage(t, Builder, rows);
  const s = new Session({ ...options, dir, scratch: scratch(t) });
  const full = new Complete({ ...options, dir, scratch: scratch(t), cold: true });
  t.after(() => {
    s.close();
    full.close();
  });
  const tickets = [],
    proofs = [];
  for (const [i, input] of rows.entries()) {
    const current = await s.validate(i, input);
    const expected = await full.validate(i, input);
    assert.equal(expected.kind, 'checked');
    for (const field of ['root', 'indexRoot', 'inputScope', 'binding', 'revision'])
      assert.equal(current[field], expected[field]);
    tickets.push(current);
    proofs.push(expected.proof);
  }
  const plan = tickets[1].metrics.partition;
  assert.equal(plan.full, null);
  assert(plan.propagated > 0 && plan.ownersSkipped > 0 && plan.headerFacts > 0);
  assert.notEqual(tickets[1].root, tickets[2].root);
  assert.equal(tickets[1].root, tickets[3].root);
  assert.equal(tickets[0].root, tickets[4].root);
  assert.equal(tickets[5].kind, 'rebind');
  s.seal();
  // Read history in reverse so a latest-only view cannot satisfy the oracle.
  for (let i = rows.length - 1; i >= 0; i--) {
    const wire = await s.export(tickets[i], rows[i]);
    assert.deepEqual(wire.proof, proofs[i]);
    assert.equal(hash(fs.readFileSync(wire.file)), wire.digest);
  }
  assert.equal(new Set(proofs.map((r) => r.snapshotId)).size, rows.length);
});
