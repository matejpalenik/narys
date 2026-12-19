'use strict';
const { test, before } = require('node:test');
const { fs, assert, path, hash, worker } = require('../qualification/reference/baseline/env.cjs');
const { Blocks, all, vector } = require('../qualification/reference/blocks.cjs');
const { Tree, pack } = require('../qualification/reference/baseline/store.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { salt } = require('../qualification/reference/directory.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { Session } = require('./session.cjs');
const { release } = require('../reuse/scope.cjs');
const { Builder } = require('../assembly/build.cjs');
const { cases } = require('../dependencies/cases.cjs');

let environment;
before(async () => {
  environment = await release();
});
function sample() {
  return cases()
    .slice(0, 2)
    .map(({ x }, i) => {
      const code = 'export function allowed(n: number) { if (n > 0) return 1; return 0; }';
      const file = { path: 'decision.ts', bytes: Buffer.from(code) };
      return {
        ...x,
        origin: { ...x.origin, revision: hash('example ' + i) },
        files: [...x.files, file],
        inventoryPaths: [...x.inventoryPaths, file.path],
      };
    });
}
function fixture(t) {
  const [a, b] = sample();
  const c = { ...b, origin: { ...b.origin, revision: hash('rebind') } };
  const scratch = fs.mkdtempSync(path.join(process.env.OUTPUT, 'negative-'));
  const opts = { workspace: 'test', generation: '1', authorize: () => true };
  const w = new Builder(scratch, { ...opts, environment });
  try {
    w.add(a);
    w.add(b);
    w.add(c);
  } finally {
    w.close();
  }
  const dir = w.dir;
  t.after(() => fs.rmSync(scratch, { recursive: true }));
  function gate(options = {}) {
    const instance = new Session({
      ...opts,
      dir,
      scratch: fs.mkdtempSync(path.join(scratch, 'session-')),
      ...options,
    });
    t.after(() => instance.close());
    return instance;
  }
  return { a, b, c, dir, gate };
}

// Manufacture a new internally consistent header. Checking only the directory
// or digest of a supplied block would accept these altered candidates.
function change(dir, index, mutate) {
  const db = new Blocks(dir, true);
  try {
    db.begin();
    const n = structuredClone(readNative(db, index));
    mutate(db, n);
    const root = db.put('manifest', n.m);
    const indexRoot = db.put(salt, { ...n.idx, content: root, files: n.m.files });
    db.db
      .prepare('INSERT OR REPLACE INTO directory(content,digest) VALUES(?,?)')
      .run(Buffer.from(root, 'hex'), Buffer.from(indexRoot, 'hex'));
    db.db
      .prepare('UPDATE revisions SET b=? WHERE n=?')
      .run(pack([3, root, n.revision, indexRoot, n.run]), index);
    const forged = readNative(db, index);
    assert.equal(forged.indexRoot, indexRoot);
    db.commit();
  } finally {
    db.close();
  }
}
function replace(db, n, kind, edit) {
  const tree = new Tree(db, 'files'),
    files = [...tree.all(n.m.files)];
  for (const entry of files) {
    const p = structuredClone(db.get('file', entry[1]));
    const rows = structuredClone([...all(db, kind, p[kind])]);
    if (!edit(rows)) continue;
    p[kind] = vector(db, kind, rows);
    entry[1] = db.put('file', p);
    n.m.files = tree.build(files);
    return;
  }
  assert.fail('missing mutation target');
}
for (const [label, mutate, why] of [
  [
    'a swapped branch',
    (db, n) =>
      replace(db, n, 'members', (rows) => {
        const yes = rows.find(
          (r) => r.kind === 'ControlFlowTransition' && r.transitionKind === 'true',
        );
        if (!yes) return false;
        yes.transitionKind = 'false';
        return true;
      }),
    /derivation mismatch records/,
  ],
  [
    'missing evidence',
    (db, n) =>
      replace(db, n, 'members', (rows) => {
        const r = rows.find((r) => r.kind === 'Callable' && r.evidenceIds.length);
        if (!r) return false;
        r.evidenceIds = [];
        return true;
      }),
    /derivation mismatch records/,
  ],
  [
    'wrong association provenance',
    (db, n) =>
      replace(db, n, 'relations', (rows) => {
        if (!rows.length) return false;
        rows[0][1].supports[0].basis = 'inferred';
        return true;
      }),
    /derivation mismatch links/,
  ],
  [
    'an omitted incoming edge',
    (db, n) =>
      replace(db, n, 'edges', (rows) => {
        const row = rows.find((v) => v?.inverse?.length);
        if (!row) return false;
        row.inverse.pop();
        return true;
      }),
    /wrong adjacency/,
  ],
  [
    'a stale class directory',
    (_db, n) => {
      n.m.types = hash('missing types');
    },
    /wrong type directory/,
  ],
  [
    'a missing member page',
    (db, n) => {
      const part = [...new Tree(db, 'files').all(n.m.files)]
        .map(([, d]) => db.get('file', d))
        .find((f) => f.members[0] > 2);
      assert.equal(
        db.db.prepare('DELETE FROM blocks WHERE k=?').run(Buffer.from(part.members[2], 'hex'))
          .changes,
        1,
      );
    },
    /missing members/,
  ],
]) {
  test('reject ' + label + ' before any success', async (t) => {
    const { dir, a, gate } = fixture(t);
    change(dir, 0, mutate);
    const session = gate();
    await assert.rejects(session.validate(0, a), why);
    await assert.rejects(session.validate(0, a), /closed/);
    assert.throws(() => open(dir, 0), /unadmitted/);
  });
}

test('recompute postings across an edit even with a matching directory header', async (t) => {
  const { dir, a, b, gate } = fixture(t);
  change(dir, 1, (db, n) => {
    const old = readNative(db, 0);
    assert.notEqual(n.idx.owners, old.idx.owners);
    n.idx = old.idx;
  });
  const session = gate();
  const checked = await session.validate(0, a);
  assert.equal(checked.kind, 'checked');
  await assert.rejects(session.validate(1, b), /wrong posting directory/);
  await assert.rejects(session.validate(1, b), /closed/);
  assert.throws(() => open(dir, 1), /unadmitted/);
});

test('reject a stale root on a byte-identical input', async (t) => {
  const { dir, a, b, c, gate } = fixture(t);
  change(dir, 2, (db, n) => {
    const first = readNative(db, 0);
    n.m = first.m;
    n.idx = first.idx;
  });
  const session = gate();
  await session.validate(0, a);
  await session.validate(1, b);
  await assert.rejects(session.validate(2, c), /different content on hit/);
});

test('discard after a late denial, then prove a clean retry and a private rebind', async (t) => {
  const { dir, a, b, c, gate } = fixture(t);
  let denied = false;
  const session = gate({ authorize: () => !denied });
  const { JenaSirOntology } = worker(
    './src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts',
  );
  const original = JenaSirOntology.prototype.verifyGraph;
  JenaSirOntology.prototype.verifyGraph = async function (...args) {
    await original.apply(this, args);
    denied = true;
  };
  try {
    await assert.rejects(session.validate(0, a), /access denied/);
  } finally {
    JenaSirOntology.prototype.verifyGraph = original;
  }
  assert(denied);
  await assert.rejects(session.validate(0, a), /closed/);
  const retry = gate();
  const running = retry.validate(0, a);
  await assert.rejects(retry.validate(0, a), /busy/);
  const first = await running;
  assert.equal(first.metrics.body.reused, 0);
  assert.equal(first.metrics.shapes.local.reused, 0);
  const edit = await retry.validate(1, b);
  const hit = await retry.validate(2, c);
  assert.equal(hit.kind, 'rebind');
  assert.equal(hit.root, edit.root);
  assert.equal(hit.proof, undefined);
  assert.notEqual(hit.binding, edit.binding);
  assert.throws(() => open(dir, 2), /unadmitted/);
});

test('decline cancellation, wrong order, extra inputs and a modified batch', async (t) => {
  const { dir, a, b, gate } = fixture(t);
  await assert.rejects(gate().validate(0, a, AbortSignal.abort()), /abort/i);
  await assert.rejects(gate().validate(1, b), /noncontiguous/);
  await assert.rejects(gate().validate(0, { ...a, model: [] }), /unsupported/);
  const live = gate();
  change(dir, 0, (_db, n) => {
    n.m.types = hash('different');
  });
  await assert.rejects(live.validate(0, a), /batch changed/);
});
