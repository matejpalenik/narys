'use strict';
// Disposable publisher only. Roll back even a probe that unexpectedly succeeds.
const path = require('node:path');
const { app, dir, assert, log, fail, hash } = require('../publication/common.cjs');
const { zstdCompressSync } = require('node:zlib');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { seal, decode } = require('../independent/database.cjs');
const { append, key } = require('../independent/publication.cjs');
const { pins } = require('../independent/worker.cjs');
const { writer } = require('../standalone-worker/publish.cjs');
const { profile } = require('../standalone-worker/reader.cjs');
const { settings } = require('../standalone-worker/isolation.cjs');
const { inTransaction } = require('./transaction.cjs');

async function trial(db, id) {
  const space = 'w' + id,
    authority = key(dir);
  const head = async () => {
    const { rows } = await db.$client.query(
      `select p.* from compact.head h join compact.pin p using(space,n) where h.space=$1`,
      [space],
    );
    assert.equal(rows.length, 1);
    return decode(authority, rows[0]);
  };
  const last = await head();
  assert.equal(last.n, 9);
  const rollback = new Error('rollback probe');
  const attempt = (fn) =>
    PostgresDatabase.transaction(db, async (tx) => {
      await fn(inTransaction(tx));
      throw rollback;
    });
  const reject = async (fn, expected) =>
    assert.rejects(attempt(fn), (e) => {
      if (e === rollback) return false;
      const cause = e.cause ?? e;
      if (expected === '42501') return cause.code === expected;
      return expected.test(cause.message);
    });
  function job(identity, overrides = {}) {
    const signed = seal(path.join(dir, '../signer'), identity);
    return { identity, signed, generation: 1, ...overrides };
  }
  const next = {
    ...last,
    n: last.n + 1,
    parent: last.revision,
    revision: hash(last.revision),
    snapshot: 'urn:narys:sir:snapshot:' + hash(last.snapshot),
  };
  const submit = (packet) => (client) => append(client, authority, packet);
  await assert.rejects(
    attempt(async (c) => assert.deepEqual(await submit(job(last))(c), { duplicate: true })),
    (e) => e === rollback,
  );
  await reject(submit(job({ ...last, root: hash(last.root) })), /conflicting delivery/);
  await reject(submit(job({ ...next, n: next.n + 1 })), /gap/);
  await reject(submit(job({ ...next, parent: null })), /wrong parent/);
  await reject(submit(job(next, { generation: 2 })), /stale lease/);
  const plain = Buffer.from('test-only rollback sentinel');
  const k = Buffer.from(hash(plain), 'hex'),
    v = zstdCompressSync(plain);
  const empty = hash(Buffer.alloc(0));
  const staged = {
    ...next,
    blocks: 1,
    bytes: 32 + v.length,
    delta: hash(k),
    aux: 0,
    cacheDelta: empty,
  };
  const entries = { blocks: () => [{ k, v }], compat: () => [] };
  await reject(
    submit(job(staged, { ...entries, blocks: () => [{ k: Buffer.alloc(32), v }] })),
    /damaged block/,
  );
  await reject(submit(job(staged, { ...entries, blocks: () => [] })), /unbound block/);
  await reject(submit(job({ ...staged, cacheDelta: hash(k) }, entries)), /unbound block/);
  const interrupted = ['manifest', 'content', 'index', 'advance'];
  for (const step of interrupted) {
    const abort = new Error('stop ' + step);
    await assert.rejects(
      attempt((c) =>
        append(c, authority, job(staged, entries), (where) => {
          if (where === step) throw abort;
        }),
      ),
      (e) => e === abort,
    );
    assert.deepEqual(await head(), last);
    for (const t of ['pin', 'block', 'compat']) {
      const column = t === 'pin' ? 'n' : 'first_n';
      const found = await db.$client.query(
        'select 1 from compact.' + t + ' where space=$1 and ' + column + '>$2',
        [space, last.n],
      );
      assert.equal(found.rowCount, 0);
    }
  }
  for (const change of [
    'update compact.block set v=v where false',
    'delete from compact.compat where false',
    'update compact.pin set revision=revision where false',
    'update native.base set valid=true where false',
    'update compact.head set expires=now() where false',
  ])
    await reject((c) => c.query(change), '42501');
  assert.deepEqual(await head(), last);
  log({
    id,
    duplicate: true,
    conflict: true,
    gap: true,
    parent: true,
    stale: true,
    corrupt: true,
    missing: true,
    missingIndex: true,
    interrupted,
    denied: 5,
  });
}
async function run() {
  settings();
  const store = writer();
  try {
    await profile(store.db.$client, 'publisher');
    for (const id of process.argv[2] === undefined ? pins.keys() : [Number(process.argv[2])]) {
      assert(pins[id]);
      await trial(store.db, id);
    }
  } finally {
    await store.close();
  }
}
run().catch((e) => {
  fail(e);
  console.error(
    String(e.cause?.message ?? e.message)
      .split('\n')[0]
      .slice(0, 142),
  );
});
