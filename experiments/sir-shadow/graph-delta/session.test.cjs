'use strict';
const { test } = require('node:test');
const { assert, hash, fs, path } = require('../qualification/reference/baseline/env.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { Session } = require('./session.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { all, Blocks, vector } = require('../qualification/reference/blocks.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { describe, qualified } = require('./partition.cjs');
const { release } = require('../reuse/scope.cjs');
const { Builder } = require('../assembly/build.cjs');

// Reuse all 23 predecessor controls, including corrupt candidates with
// internally consistent headers. Only change the tested session.
const { fixture, change } = adapt(
  '../export-split/session.test.cjs',
  [
    ["const { Session } = require('./session.cjs');", 'module.exports={};'],
    ['function local(t) {', 'module.exports={fixture,change}; function local(t) {'],
  ],
  { Session },
);

test('retain body links on the callable even though only its declaration is revisited', async (t) => {
  const { a, b, gate } = fixture(t);
  const session = gate();
  const seed = await session.validate(0, a);
  const edit = await session.validate(1, b);
  const { partition } = edit.metrics;
  assert.equal(partition.full, null);
  assert(partition.omitted > 0 && partition.inheritedRoots > 0 && partition.indirect > 0);
  assert.equal(edit.proof.current.n + partition.inherited, edit.proof.inventory.facts);
  assert.equal(edit.proof.basis, seed.root);
  assert(!('assembly' in edit.proof) && !('snapshotId' in edit.proof));
  session.seal();
  const wire = await session.export(edit, b);
  assert.equal(wire.proof.lanes.facts.n, edit.proof.inventory.facts);
  assert.notEqual(wire.proof.lanes.facts.n, edit.proof.inventory.facts - partition.inheritedRoots);
  assert.equal(wire.proof.verified, edit.proof.inventory.verified);
  assert.equal(wire.proof.retained, edit.proof.inventory.retained);
});

test('reject a missing page first introduced on an edit despite valid manifests', async (t) => {
  const { a, b, gate, dir } = fixture(t);
  const keys = (i) => {
    const v = open(dir, i, { privateView: true });
    try {
      return [...v.files()].map(([, p]) => p.members[2]);
    } finally {
      v.db.close();
    }
  };
  const old = new Set(keys(0));
  const added = keys(1).find((k) => k && !old.has(k));
  assert(added);
  const d = new Blocks(dir, true);
  try {
    assert.equal(
      d.db.prepare('DELETE FROM blocks WHERE k=?').run(Buffer.from(added, 'hex')).changes,
      1,
    );
  } finally {
    d.close();
  }
  const s = gate();
  await s.validate(0, a);
  await assert.rejects(s.validate(1, b), /missing members/);
  assert.throws(() => s.seal(), /closed/);
  assert.throws(() => open(dir, 1), /unadmitted/);
});

test('an earlier authorization remains necessary after an edit and a rebind', async (t) => {
  const { a, b, c, gate } = fixture(t);
  let denied;
  const s = gate({ authorize: (o) => o.revision !== denied });
  await s.validate(0, a);
  const edit = await s.validate(1, b);
  assert(edit.proof.inventory);
  const hit = await s.validate(2, c);
  s.seal();
  denied = a.origin.revision;
  await assert.rejects(s.export(hit, c), /access denied/);
  await assert.rejects(s.export(edit, b), /access denied/);
});

test('changed rules or extra contexts disable partition reuse', async (t) => {
  const { dir } = fixture(t);
  const v = open(dir, 0, { privateView: true });
  try {
    const env = await release();
    assert(qualified(env, v.m));
    for (const k of ['ontology', 'schema'])
      assert(!qualified({ ...env, [k]: hash('different') }, v.m));
    assert(!qualified(env, { ...v.m, contexts: [1, 0, hash('context')] }));
    assert(!qualified(env, { ...v.m, ontology: { modules: ['software', 'another'] } }));
  } finally {
    v.db.close();
  }
});

test('unclassified kinds, cross-owner containment and inverse edges cannot be skipped', (t) => {
  const { dir } = fixture(t);
  const v = open(dir, 0, { privateView: true });
  try {
    for (const [s, vectors] of v.files()) {
      const input = [...all(v.db, 'members', vectors.members)];
      if (!input.some((r) => r.kind === 'ControlPoint')) continue;
      assert.equal(vectors.members[1], 0);
      const p = { s, vectors, n: input.length };
      assert.equal(describe(v.db, p).reason, undefined);
      for (const mutate of [
        (rows) => {
          rows.find((r) => r.kind === 'ControlPoint').kind = 'Unknown';
        },
        (rows) => {
          rows.find((r) => r.kind === 'ControlPoint').regionId = rows.findIndex(
            (r) => r.kind === 'Callable',
          );
        },
        (rows) => {
          rows.find((r) => r.placement?.kind === 'child').placement.parentId = rows.findIndex(
            (r) => r.kind === 'Callable',
          );
        },
        (rows) => {
          rows.find((r) => r.kind === 'Callable').evidenceIds = [
            rows.findIndex((r) => r.kind === 'ControlPoint'),
          ];
        },
      ]) {
        const copy = structuredClone(input);
        mutate(copy);
        const db = { get: (type, id) => (id === vectors.members[2] ? copy : v.db.get(type, id)) };
        assert(describe(db, p).reason);
      }
      return;
    }
    assert.fail('control points required');
  } finally {
    v.db.close();
  }
});

test('reject a forged branch inside an unchanged body after a valid seed', async (t) => {
  const { a, b, gate, dir } = fixture(t);
  change(dir, 1, (db, n) => {
    const files = new Tree(db, 'files');
    const entries = [...files.all(n.m.files)];
    for (const entry of entries) {
      const f = structuredClone(db.get('file', entry[1]));
      const rows = structuredClone([...all(db, 'members', f.members)]);
      if (!rows.some((r) => r.kind === 'SourceSpan' && r.path === 'decision.ts')) continue;
      const branch = rows.find(
        (r) => r.kind === 'ControlFlowTransition' && r.transitionKind === 'true',
      );
      assert(branch);
      branch.transitionKind = 'false';
      f.members = vector(db, 'members', rows);
      entry[1] = db.put('file', f);
      n.m.files = files.build(entries);
      return;
    }
    assert.fail('unchanged decision required');
  });
  const session = gate();
  const seed = await session.validate(0, a);
  await assert.rejects(session.validate(1, b), /derivation mismatch/);
  assert.throws(() => session.seal(), /closed/);
  await assert.rejects(session.export(seed, a), /closed/);
});

test('a different identity profile requires full checks before reuse resumes', async (t) => {
  const { a, b, dir } = fixture(t);
  const scope = { workspace: 'test', generation: 'profile', authorize: () => true };
  const scratch = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const step = { ...b, origin: { ...b.origin, revision: hash('new profile').slice(0, 40) } };
  const next = { ...a, origin: { ...a.origin, revision: hash('third version').slice(0, 40) } };
  const builder = new Builder(scratch, { ...scope, environment: await release() });
  try {
    for (const x of [a, step, next]) builder.add(x);
  } finally {
    builder.close();
  }
  const session = new Session({
    ...scope,
    dir: builder.dir,
    scratch: fs.mkdtempSync(path.join(scratch, 'check-')),
  });
  t.after(() => session.close());
  await session.validate(0, a);
  const full = await session.validate(1, step);
  assert.equal(full.metrics.partition.full, 'changed profile');
  assert.equal(full.metrics.partition.omitted, 0);
  assert(full.proof.assembly);
  const delta = await session.validate(2, next);
  assert.equal(delta.proof.basis, full.root);
  assert.equal(delta.metrics.partition.full, null);
  assert(delta.metrics.partition.omitted > 0);
});
