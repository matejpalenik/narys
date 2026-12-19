'use strict';
const { test } = require('node:test');
const { fs, assert, path, hash, clock } = require('../qualification/reference/baseline/env.cjs');
const { cases } = require('../dependencies/cases.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { Builder } = require('./build.cjs');

let environment;
require('node:test').before(async () => {
  environment = await require('../reuse/scope.cjs').release();
});
const config = () => ({
  environment,
  workspace: 'example',
  generation: 'first',
  authorize: () => true,
});
function instance(t, options = config()) {
  const d = fs.mkdtempSync(path.join(process.env.OUTPUT, 'exercise-'));
  const writer = new Builder(d, options);
  t.after(() => {
    writer.close();
    fs.rmSync(d, { recursive: true });
  });
  return writer;
}
test('changed bindings replace old postings, matching a clean build without re-encoding all members', (t) => {
  const history = cases(),
    w = instance(t);
  const a = history[4].x,
    b = history[5].x;
  const before = w.add(a);
  const after = w.add(b);
  assert.notEqual(before.root, after.root);
  assert(after.skipped > 0 && after.rebound > 0 && after.encoded < after.members);
  const fresh = instance(t).add(b);
  assert.equal(after.root, fresh.root);
  assert.equal(after.indexRoot, fresh.indexRoot);
  const v = open(w.dir, 0, { privateView: true });
  try {
    assert.equal(v.root, before.root);
  } finally {
    v.db.close();
  }
  const repeated = w.add({ ...b, origin: { ...b.origin, revision: hash('another revision') } });
  assert.equal(repeated.root, after.root);
  assert.equal(repeated.encoded, 0);
  assert.equal(repeated.programs, 0);
});
test('refuse changes of authority, repository and input shape', (t) => {
  const x = cases()[0].x;
  const options = config(),
    w = instance(t, options);
  w.add(x);
  assert.throws(() => w.add({ ...x, origin: { ...x.origin, repository: 'other' } }), /repository/);
  assert.throws(() => instance(t).add({ ...x, model: [] }), /unsupported/);
  assert.throws(() => instance(t, { ...config(), authorize: () => false }).add(x), /denied/);
});

function input(name, files) {
  return {
    origin: { repository: 'example/catalog', revision: hash(name) },
    startedAt: clock,
    files: Object.entries(files).map(([path, code]) => ({ path, bytes: Buffer.from(code) })),
    workspaceRoots: [],
    inventoryPaths: Object.keys(files),
  };
}
test('cross-file order, target movement, overflow and reversion agree with independent empty stores', (t) => {
  const head = 'export function target(){return 1}';
  const client =
    "import { target } from './base'; export function use(){" + 'target();'.repeat(137) + '}';
  const files = { 'base.ts': head, 'one.ts': client, 'two.ts': client };
  const shifted = { ...files, 'base.ts': 'export const before = true;\n' + head };
  const revisions = [
    files,
    shifted,
    { 'two.ts': client, 'one.ts': client, 'base.ts': head },
    { 'one.ts': client, 'base.ts': head },
    files,
  ];
  const w = instance(t);
  let first;
  for (const [i, set] of revisions.entries()) {
    const x = input('history ' + i, set);
    const result = w.add(x);
    const fresh = instance(t).add(x);
    assert.equal(result.root, fresh.root);
    assert.equal(result.indexRoot, fresh.indexRoot);
    if (!i) first = result;
    if (i === 3) assert(result.removed > 0);
    if (i === 4) assert.equal(result.root, first.root);
  }
});
test('revocation after preparation rolls back and poisons the failed generation', (t) => {
  const opts = config(),
    w = instance(t, opts),
    [a, b] = cases().map((v) => v.x);
  const old = w.add(a);
  let seen = 0;
  opts.authorize = (o) => o.revision !== b.origin.revision || ++seen === 1;
  assert.throws(() => w.add(b), /access denied/);
  assert.throws(() => w.add(a), /closed/);
  assert.throws(() => open(w.dir, 1, { privateView: true }), /absent receipt/);
  assert.throws(() => open(w.dir, 0), /unadmitted/);
  const prior = open(w.dir, 0, { privateView: true });
  try {
    assert.equal(prior.root, old.root);
  } finally {
    prior.db.close();
  }
});
test('policy, implementation, input mutation and hidden basis are guarded on hits', (t) => {
  const [a, b] = cases().map((v) => v.x);
  for (const field of ['generation', 'environment']) {
    const opts = config(),
      w = instance(t, opts);
    w.add(a);
    opts[field] = field === 'environment' ? { ...environment, code: hash('changed') } : 'next';
    assert.throws(() => w.add(a), /changed policy|changed release/);
  }
  const opts = config(),
    w = instance(t, opts);
  w.add(a);
  const same = { ...a, origin: { ...a.origin, revision: hash('same inputs') } };
  assert(w.add(same).reuse);
  opts.authorize = (o) => o.revision !== a.origin.revision;
  assert.throws(() => w.add(same), /basis denied/);
  const control = config(),
    work = instance(t, control);
  let count = 0;
  control.authorize = () => {
    assert.throws(() => work.add(a), /busy/);
    if (++count === 2) b.files[0].bytes[0] ^= 1;
    return true;
  };
  assert.throws(() => work.add(b), /changed input/);
});
test('reject a stale index, corrupt content and a damaged scratch fragment', (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const { Scratch } = require('./scratch.cjs');
  const { checkBlocks } = require('./audit.cjs');
  const w = instance(t),
    [a, b] = cases().map((v) => v.x);
  w.add(a);
  const db = new DatabaseSync(path.join(w.dir, 'blocks.sqlite'));
  try {
    checkBlocks({ db });
    db.exec('UPDATE directory SET digest=zeroblob(32)');
    assert.throws(() => w.add(b), /index mismatch/);
    db.exec('UPDATE blocks SET v=zeroblob(8) WHERE k=(SELECT k FROM blocks LIMIT 1)');
    assert.throws(() => checkBlocks({ db }), /bad block|decompress|Unknown frame/i);
  } finally {
    db.close();
  }
  const scratch = new Scratch(':memory:');
  try {
    const id = scratch.store(['source']);
    scratch.store(['wrong']);
    scratch.db
      .prepare('UPDATE chunks SET v=(SELECT v FROM chunks WHERE k<>?) WHERE k=?')
      .run(Buffer.from(id, 'hex'), Buffer.from(id, 'hex'));
    assert.throws(() => scratch.read(id), /corrupt fragment/);
  } finally {
    scratch.close();
  }
});
