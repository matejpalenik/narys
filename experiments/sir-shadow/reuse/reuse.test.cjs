'use strict';
const { test, before } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { assert, fs, hash, TS } = require('../qualification/reference/baseline/env.cjs');
const { at } = require('../qualification/reference/blocks.cjs');
const { lanes } = require('../qualification/reference/lanes.cjs');
const { select } = require('../qualification/reference/binding.cjs');
const { fingerprint } = require('../qualification/reference/identity.cjs');
const { input, settings, read, cold, lookup } = require('./study.cjs');
const { portable } = require('./scope.cjs');
const { reuse } = require('./reuse.cjs');
const { replay } = require('./audit.cjs');
const { observe } = require('./observe.cjs');
const config = require('../qualification/reference/example.cjs');

const stop = () => {
  throw Error('cold fallback');
};
let options, cache, initial;
before(async () => {
  assert.equal(process.env.PROFILE, 'check');
  options = await settings(input(0));
  cache = reuse(options);
  initial = read(0);
});

test('same inputs, different commit and clock, no target grant, no inherited approval', async () => {
  assert.throws(() => select(options.archive, 1), /absent receipt/);
  const x = input(1);
  x.startedAt = new Date(Date.parse(x.startedAt) + 17000).toISOString();
  const measured = await observe(() => cache.run(x, initial, stop), true);
  assert.equal(measured.value.kind, 'rebind');
  const current = measured.value.receipt;
  assert.throws(() => cache.read(input(1), current, () => {}), /stale target/);
  assert.throws(() => cache.read(x, read(1), () => {}), /stale target/);
  const actual = cache.read(x, current, (v) => replay(v, x));
  const { primary } = await cold(x, 1);
  const snapshot = primary.serialize();
  assert.equal(actual.assembly, primary.nativeId);
  assert.equal(actual.snapshotId, snapshot.snapshotId);
  assert.deepEqual(actual.lanes.runs, fingerprint(snapshot.provenance.runs));
  assert.deepEqual(actual.lanes.facts, fingerprint(snapshot.provenance.facts));
  assert.throws(() => select(options.archive, 1), /absent receipt/);
});

test('100 successive origins, constant receipt width, direct original grant and exact replay', async () => {
  const base = await cache.run(input(0), initial, stop);
  let previous = initial;
  await observe(async () => {
    for (let i = 1; i <= 100; i++) {
      const x = input(0);
      x.origin.revision = hash('revision ' + i).slice(0, 40);
      const next = await cache.run(x, previous, stop);
      assert.equal(next.kind, 'rebind');
      assert.equal(next.receipt.length, initial.length);
      assert.notEqual(next.witness.sourceId, base.witness.sourceId);
      assert.equal(next.witness.blocks, base.witness.blocks);
      assert.deepEqual(next, await cache.run(x, initial, stop));
      previous = next.receipt;
    }
  }, true);
  assert((await cache.run(input(0), previous, stop)).receipt.equals(initial));
});

test('one byte, a negative dependency, a path, a root or a different selection order invalidates work', async () => {
  const x = input(0);
  for (const [i, file] of x.files.entries()) {
    for (let j = 0; j < file.bytes.length; j++) {
      const changed = input(0);
      changed.files[i].bytes[j] ^= 1;
      await assert.rejects(cache.run(changed, initial, stop), /cold fallback/);
    }
  }
  for (const change of [
    (x) => x.inventoryPaths.push('missing.ts'),
    (x) => x.inventoryPaths.reverse(),
    (x) => x.files.reverse(),
    (x) => x.files.pop(),
    (x) => x.workspaceRoots.push('new'),
    (x) => (x.inventoryPaths[0] = x.files[0].path = 'renamed.ts'),
    (x) => (x.files[0].bytes = Buffer.alloc(0)),
    (x) => {
      x.inventoryPaths.push('tsconfig.json');
      x.files.push({ path: 'tsconfig.json', bytes: Buffer.from('{}') });
    },
  ]) {
    const changed = input(0);
    change(changed);
    await assert.rejects(cache.run(changed, initial, stop), /cold fallback/);
    assert.throws(() => cache.read(changed, initial, () => {}), /stale problem/);
  }
  const different = input(0);
  different.origin.repository += '-other';
  await assert.rejects(cache.run(different, initial, stop), /access denied/);
  await assert.rejects(
    reuse({ ...options, authorize: () => true }).run(different, initial, stop),
    /cold fallback/,
  );
});

test('all authority, compiler, dependency and validator contributions invalidate the receipt', async () => {
  for (const part of ['environment', 'policy']) {
    for (const field of Object.keys(options[part])) {
      const changed = { ...options[part], [field]: hash('changed ' + field) };
      const other = reuse({ ...options, [part]: changed, authorize: () => true });
      await assert.rejects(other.run(input(0), initial, stop), /cold fallback/);
      assert.throws(() => other.read(input(0), initial, () => {}), /stale problem/);
    }
  }
});

test('unknown contributors, incomplete inventories and malformed requests cannot hit', async () => {
  for (const change of [
    (x) => (x.projects = []),
    (x) => (x.model = { claims: [] }),
    (x) => (x.dependencies = []),
    (x) => (x.files[0].project = 'A'),
    (x) => x.inventoryPaths.pop(),
    (x) => x.files.push(x.files[0]),
    (x) => (x.startedAt = 'later'),
    (x) => (x.origin.revision = ''),
    (x) => x.inventoryPaths.push(x.inventoryPaths[0]),
  ]) {
    const x = input(0);
    change(x);
    await assert.rejects(
      cache.run(x, initial, () => assert.fail('wrong dispatch')),
      (e) => !e.message.includes('wrong dispatch'),
    );
  }
});

test('overlapping programs produce actual revision-dependent contexts and block rebinding', () => {
  const rows = config.examples[0];
  const snapshots = [0, 1].map((i) => {
    const x = input(i);
    x.origin.repository = config.repository;
    x.files = Object.entries(rows).map(([path, v]) => ({ path, bytes: Buffer.from(v) }));
    x.inventoryPaths = Object.keys(rows);
    x.workspaceRoots = config.workspaceRoots;
    return new TS().extract(x).candidate();
  });
  assert(snapshots[0].contexts.length);
  assert.notDeepEqual(snapshots[0].contexts, snapshots[1].contexts);
  for (const snapshot of snapshots) assert(!portable(snapshot));
  const s = new TS().extract(input(0)).candidate();
  assert(portable(s));
  assert(
    !portable({
      ...s,
      records: [{ kind: 'Application', facets: [{ kind: 'frontend.WebFrontend' }] }],
    }),
  );
  assert(!portable({ ...s, provenance: { runs: [...s.provenance.runs, { producer: 'model' }] } }));
});

test('require live permissions for both origins, during fallback and on every read', async () => {
  for (const i of [0, 1]) {
    const deny = input(i).origin.revision;
    const restricted = reuse({ ...options, authorize: (o) => o.revision !== deny });
    await assert.rejects(restricted.run(input(1), initial, stop), /access denied/);
    assert.throws(() => restricted.read(input(1), read(1), () => assert.fail()), /access denied/);
  }
  let live = true;
  const revoked = reuse({ ...options, authorize: () => live });
  await assert.rejects(
    revoked.run(input(2), initial, async () => {
      live = false;
      return {};
    }),
    /access denied/,
  );
  const x = input(2);
  await assert.rejects(
    cache.run(x, initial, async () => {
      x.files.pop();
      return {};
    }),
    /Expected values/,
  );
  await assert.rejects(
    cache.run(input(2), initial, () => {
      throw Error('interrupted');
    }),
    /interrupted/,
  );
  await assert.rejects(cache.run(input(2), initial, () => ({ index: 2, primary: {} })));
  assert((await cache.run(input(0), initial, stop)).receipt.equals(initial));
});

test('stale or damaged private bindings cannot supply a read or a hit', async () => {
  const corrupt = Buffer.from(initial);
  corrupt[corrupt.length - 1] ^= 1;
  for (const bad of [corrupt, initial.subarray(0, 32), Buffer.alloc(0)]) {
    await assert.rejects(cache.run(input(1), bad, stop), /invalid private binding/);
    assert.throws(() => cache.read(input(0), bad, () => {}), /invalid private binding/);
  }
  assert.throws(() => cache.read(input(1), initial, () => {}), /stale target/);
  assert.throws(() => cache.read(input(2), initial, () => {}), /stale problem/);
});

function damaged(mutate) {
  const archive = fs.mkdtempSync(process.env.OUTPUT + '/fault-');
  const path = archive + '/blocks.sqlite';
  fs.copyFileSync(options.archive + '/blocks.sqlite', path, fs.constants.COPYFILE_EXCL);
  const db = new DatabaseSync(path);
  try {
    mutate(db);
  } finally {
    db.close();
  }
  return reuse({ ...options, archive });
}

test('recheck grant, content and index roots, then verify every accessed block', async () => {
  const g = select(options.archive, 0);
  for (const [mutation, reason] of [
    [(db) => db.exec('DELETE FROM native_grants WHERE n=0'), /unadmitted/],
    [
      (db) =>
        db.exec('UPDATE native_grants SET b=(SELECT b FROM native_grants WHERE n=2) WHERE n=0'),
      /different receipt/,
    ],
    [
      (db) => db.exec('UPDATE native_grants SET b=zeroblob(length(b)) WHERE n=0'),
      /invalid admission signature/,
    ],
    ...[g.content, g.root].map((digest) => [
      (db) => db.prepare('DELETE FROM blocks WHERE k=?').run(Buffer.from(digest, 'hex')),
      /missing/,
    ]),
  ]) {
    const broken = damaged(mutation);
    await assert.rejects(broken.run(input(1), initial, stop), reason);
    assert.throws(() => broken.read(input(0), initial, () => {}), reason);
  }
  const key = cache.read(input(0), initial, (v) => {
    for (const [, part] of v.files())
      if (part.evidence?.blocks[0]) return at(v.db, 'chunks', part.evidence.blocks, 0);
  });
  assert(key);
  const broken = damaged((db) =>
    db.prepare('DELETE FROM blocks WHERE k=?').run(Buffer.from(key, 'hex')),
  );
  // Selection never scans the full store. Missing deep evidence must fail
  // on use, even though its authenticated root is still present.
  assert.equal((await broken.run(input(1), initial, stop)).kind, 'rebind');
  assert.throws(
    () => broken.read(input(1), read(1), (v) => [...lanes(v, input(1)).members(true)]),
    /missing bytes/,
  );
});

test('recover a non-adjacent earlier input through its key without a chain', async () => {
  for (const index of [0, 2, 1, 2, 0]) {
    const result = await cache.run(input(index), lookup, stop);
    assert(result.receipt.equals(read(index)));
    assert.equal(result.kind, index === 1 ? 'rebind' : 'retry');
  }
  await assert.rejects(
    cache.run(input(0), () => Buffer.from('bad'), stop),
    /invalid private binding/,
  );
});
