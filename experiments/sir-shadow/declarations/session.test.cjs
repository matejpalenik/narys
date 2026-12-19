'use strict';
const { test } = require('node:test');
const { fs, path, assert, app } = require('../qualification/reference/baseline/env.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { all, vector, Blocks } = require('../qualification/reference/blocks.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { Session } = require('./session.cjs');
const { Split, slot, open } = require('./store.cjs');
const { Builder } = require('./builder.cjs');
const { select, moduleCount } = require('./partition.cjs');
const fc = app('fast-check');

// Replay the predecessor suites with the same mutations on split batches.
// Only swap the storage, writer and session factories. Keep every assertion.
const writer = ["const { Builder } = require('../assembly/build.cjs');", ''];
const reader = ["const { open } = require('../qualification/reference/reader.cjs');", ''];
const shim = ["const { adapt } = require('../receipts/adapter.cjs');", ''];
function suite(file, changes, vars) {
  if (file === '../admission/admission.test.cjs')
    return adapt(
      file,
      [...changes, writer, reader, ['const { Blocks, all, vector }', 'const { all, vector }']],
      { ...vars, Builder, Blocks: Split, open },
    );
  if (file === '../export-split/session.test.cjs')
    return adapt(file, [...changes, shim, reader], { ...vars, adapt: suite, open });
  return adapt(file, changes, vars);
}
const { fixture, change } = adapt(
  '../graph-delta/session.test.cjs',
  [
    shim,
    writer,
    reader,
    ["\nconst { Session } = require('./session.cjs');", ''],
    ['const { all, Blocks, vector }', 'const { all, vector }'],
    ['const { fixture, change } = adapt(', 'const { fixture, change } = module.exports = adapt('],
  ],
  { adapt: suite, Session, Builder, Blocks: Split, open },
);

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(process.env.OUTPUT, 'pages-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
}
test('arbitrary interleaving preserves every logical slot and isolates point reads', (t) => {
  const dir = scratch(t),
    a = new Blocks(scratch(t), true),
    b = new Split(dir, true);
  try {
    a.begin();
    b.begin();
    const kinds = fc.constantFrom(
      'SourceSpan',
      'Callable',
      'ControlPoint',
      'TargetBinding',
      'Return',
      'AnalysisGap',
      'TypeDeclaration',
    );
    fc.assert(
      fc.property(fc.array(kinds, { minLength: 1, maxLength: 310 }), (kinds) => {
        const rows = kinds.map((kind, i) => ({ kind, i }));
        const input = vector(a, 'members', rows);
        const output = vector(b, 'members', rows);
        assert.deepEqual(output, input);
        assert.deepEqual([...all(b, 'members', output)], rows);
        for (const i of [0, Math.floor(rows.length / 2), rows.length - 1])
          assert.deepEqual(slot(b, output, i), rows[i]);
      }),
      { seed: 6147, numRuns: 120 },
    );
    const rows = [{ kind: 'Callable' }, { kind: 'Return', n: 1 }, { kind: 'SourceSpan' }];
    const page = vector(b, 'members', rows);
    const first = b.route(page[2]).keys;
    const second = b.route(
      vector(b, 'members', [rows[0], { kind: 'Return', n: 2 }, rows[2]])[2],
    ).keys;
    assert.equal(first[0], second[0]);
    assert.notEqual(first[1], second[1]);
    assert.equal(first[2], second[2]);
    b.commit();
    const cold = new Split(dir);
    try {
      const loads = [];
      cold.onFetch = (k) => loads.push(k);
      assert.deepEqual(slot(cold, page, 0), rows[0]);
      assert.deepEqual(loads, ['declaration']);
      assert.throws(() => slot(cold, page, 3), /absent slot/);
    } finally {
      cold.close();
    }
  } finally {
    a.close();
    b.close();
  }
});

test('reject a missing stripe, substituted payload, role swap and ambiguous routing', (t) => {
  const dir = scratch(t),
    w = new Split(dir, true);
  const rows = [{ kind: 'SourceModule' }, { kind: 'Return' }];
  const k = w.put('members', rows),
    key = Buffer.from(k, 'hex');
  try {
    const original = JSON.parse(Buffer.from(w.lookup.get(key).v));
    function rejects(change, why) {
      const parts = structuredClone(original);
      change(parts);
      w.db.prepare('UPDATE blocks SET v=? WHERE k=?').run(Buffer.from(JSON.stringify(parts)), key);
      const fresh = new Split(dir);
      try {
        assert.throws(() => fresh.get('members', k), why);
      } finally {
        fresh.close();
      }
    }
    rejects(([, , ids]) => {
      ids[1] = '0'.repeat(64);
    }, /missing body/);
    rejects(([, , ids]) => {
      ids[0] = w.put('declaration', [{ kind: 'Callable' }]);
    }, /wrong member assembly/);
    rejects((p) => {
      p[1] = '10';
      p[2][1] = w.put('body', [rows[0]]);
      p[2][0] = w.put('declaration', [rows[1]]);
    }, /misplaced member/);
    rejects((p) => p.push('extra'), /ambiguous member directory/);
  } finally {
    w.close();
  }
});

test('independent closure includes reverse consumers, cycles and the precise evidence of external endpoints', () => {
  const arc = fc.tuple(fc.nat(8), fc.nat(8), fc.boolean());
  fc.assert(
    fc.property(fc.array(arc, { maxLength: 40 }), fc.nat(8), (arcs, change) => {
      const files = Array.from({ length: 10 }, (_, s) => ({ s, dependencies: new Map() }));
      const make = () =>
        new Map(
          files.map(({ s }) => [
            s,
            {
              key: s,
              extra: new Set(),
              cut: { graph: { global: false, ends: new Map([[0, [2]]]) } },
            },
          ]),
        );
      const previous = { parts: make() },
        parts = make();
      previous.parts.get(change).key = -1;
      const want = new Set([9, change]);
      for (const [a, b, chain] of arcs) {
        const deps = files[a].dependencies;
        deps.set(deps.size, { s: b, i: chain ? 1 : 0 });
        if (b === change) want.add(a);
      }
      // Independent fixed point with arbitrary directed and cyclic graphs.
      for (let i = 0; i < files.length; i++)
        for (const [a, b, chain] of arcs)
          if (chain && (want.has(a) || want.has(b))) {
            want.add(a);
            want.add(b);
          }
      const plan = { active: new Set([change]), next: { parts }, metrics: {} };
      const got = select(plan, files, previous, { s: 9, i: 0 });
      assert.deepEqual(got, want);
      for (const { s } of files) {
        const endpoint = !want.has(s) && arcs.some(([a, b]) => b === s && want.has(a));
        assert.deepEqual(parts.get(s).visible, new Set(endpoint ? [0, 2] : []));
      }
    }),
    { seed: 1657, numRuns: 500 },
  );
});

test('a replaced declaration in an otherwise inherited owner cannot use the old proof', async (t) => {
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
      const r = rows.find((m) => m.kind === 'Callable');
      if (!r) continue;
      r.evidenceIds = [];
      p.members = vector(db, 'members', rows);
      entry[1] = db.put('file', p);
      n.m.files = tree.build(files);
      return;
    }
    assert.fail('requires an inherited declaration');
  });
  const session = gate();
  await session.validate(0, a);
  await assert.rejects(session.validate(1, b), /derivation mismatch/);
  assert.throws(() => session.seal(), /closed/);
});

test('module keys cannot silently overlap an omitted owner', () => {
  const keys = (...entries) =>
    new Map(entries.map((modules, i) => [i, { cut: { graph: { modules } } }]));
  assert.equal(moduleCount(keys(['first.ts'], [], ['second.ts'])), 2);
  assert.equal(moduleCount(keys(['same.ts'], ['same.ts'])), null);
  assert.equal(moduleCount(keys(['ok.ts'], [null])), null);
  assert.equal(moduleCount(keys(['same.ts', 'same.ts'])), null);
});

test('a type-only edit follows re-exports beyond the immediate importer and matches a full check', async (t) => {
  const { hash, clock } = require('../qualification/reference/baseline/env.cjs');
  const { release } = require('../reuse/scope.cjs');
  const options = {
    environment: await release(),
    workspace: 'test',
    generation: 'lineage',
    authorize: () => true,
  };
  function source(field) {
    const files = {
      'model.ts': 'export interface Point { coordinate: ' + field + ' }',
      'first.ts': "export { Point } from './model';",
      'second.ts': "export { Point } from './first';",
      'consumer.ts': "import type { Point } from './second'; export type Axis=Point;",
      'unrelated.ts': 'export type Text=string;',
    };
    return {
      origin: { repository: 'example/cartography', revision: hash(field).slice(0, 40) },
      startedAt: clock,
      workspaceRoots: [],
      inventoryPaths: Object.keys(files),
      files: Object.entries(files).map(([path, value]) => ({ path, bytes: Buffer.from(value) })),
    };
  }
  const a = source('number'),
    b = source('string');
  async function check(inputs) {
    const w = new Builder(scratch(t), options);
    try {
      for (const input of inputs) w.add(input);
    } finally {
      w.close();
    }
    const session = new Session({ ...options, dir: w.dir, scratch: scratch(t) });
    try {
      let result;
      for (const [i, input] of inputs.entries()) result = await session.validate(i, input);
      session.seal();
      const wire = await session.export(result, b);
      return { plan: result.metrics.partition, wire };
    } finally {
      session.close();
    }
  }
  const delta = await check([a, b]);
  assert.equal(delta.plan.full, null);
  assert(delta.plan.propagated >= 1);
  assert(delta.plan.ownersSkipped >= 1);
  const full = await check([b]);
  assert.equal(full.plan.full, 'initial');
  assert.equal(delta.wire.digest, full.wire.digest);
  assert.deepEqual(delta.wire.proof, full.wire.proof);
});
