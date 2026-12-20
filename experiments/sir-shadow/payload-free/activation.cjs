'use strict';
// A lock is meaningful only on the physical tables the reader uses.
// Structural activations here reuse existing production seals. They neither
// create a seal nor assert eligibility for retained worker snapshots.
const {
  app,
  assert,
  dir,
  shared,
  log,
  fail,
  budget,
  SirDraftSchema,
} = require('../publication/common.cjs');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { PostgresSirStore } = shared('postgres-sir-store');
const { sql } = app('drizzle-orm');
const { pins } = require('../independent/worker.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { candidate, controller, withClient, rows } = require('./recovery.cjs');

async function activate(tx, store, target, snapshot, verificationKey) {
  const { workspaceId: space, origin } = target;
  const { rows: found } = await tx.execute(sql`select p.*,k.source_revision_id
    from compact.pin p join compact.head h using(space)
    join native.origin_key k on k.workspace_id=p.space and k.snapshot_id=p.snapshot and k.revision_identifier=p.revision
    where p.space=${space} and p.snapshot=${snapshot} and p.n<=h.n
    for share of p,h,k`);
  if (found.length !== 1) throw new Error('compact revision unavailable');
  const pin = decode(verificationKey, found[0]);
  assert.equal(pin.origin.id, found[0].source_revision_id);
  assert.equal(pin.origin.revisionIdentifier, origin.revision);
  assert.equal(pin.revision, origin.revision);
  assert.equal(pin.origin.repositoryIdentifier, origin.repository);
  await store.activate(target, snapshot, tx);
}

async function trial(id, admin, other) {
  const space = 'w' + id,
    history = rows('control', id),
    store = new PostgresSirStore(admin.db, new SirDraftSchema());
  const authority = key(dir),
    tx = (fn) => PostgresDatabase.transaction(admin.db, fn);
  const sameDB = await connect(config(dir, space));
  try {
    assert.equal(
      (await sameDB.query('select current_database() as db')).rows[0].db,
      candidate().database,
    );
  } finally {
    await sameDB.end();
  }
  const { origin } = await store.desired(space);
  await withClient(id, space, async (client, request, expect) => {
    let old = history.at(-1);
    await expect(old);
    const tip = old.n;
    for (const [n, row] of history.entries()) {
      const target = await store.request(space, {
        repository: origin.repository,
        revision: row.revision,
      });
      const apply = (t) => activate(t, store, target, row.snapshot, authority);
      if (n === 0) {
        const abort = new Error('abort while locked');
        const touch = () => other.query('update compact.head set n=n where space=$1', [space]);
        await assert.rejects(
          tx(async (t) => {
            await apply(t);
            await other.query("set lock_timeout='200ms'");
            await assert.rejects(touch(), { code: '55P03' });
            await expect(old);
            throw abort;
          }),
          (error) => error === abort,
        );
        assert.equal((await touch()).rowCount, 1);
        await other.query('reset lock_timeout');
        await expect(old);
      }
      if (n === 1) {
        // A stale preflight is insufficient even when it did succeed.
        assert.equal((await client.db.resolve(space, row.snapshot, budget({}))).kind, 'ready');
        const move = async (from, to) =>
          assert.equal(
            (
              await other.query('update compact.head set n=$1 where space=$2 and n=$3', [
                to,
                space,
                from,
              ])
            ).rowCount,
            1,
          );
        await move(tip, 0);
        try {
          await assert.rejects(tx(apply), /compact revision unavailable/);
          assert.equal((await request(row.snapshot)).status, 404);
          await expect(old);
        } finally {
          await move(0, tip);
        }
      }
      if (n === 2) {
        await assert.rejects(
          tx(async (t) => {
            await t.execute(sql`update compact.pin set signature=set_byte(signature,0,get_byte(signature,0)#1)
          where space=${space} and snapshot=${row.snapshot}`);
            await apply(t);
          }),
          /untrusted pin/,
        );
        await expect(old);
      }
      await tx(apply);
      await expect(row);
      await expect(old, true);
      old = row;
    }
  });
  await withClient(id, 'job' + id, async (_, request, expect) => {
    assert.equal((await request()).status, 409);
    for (const row of rows('job', id)) await expect(row, true);
  });
  await withClient(id, 'active' + id, async (_, __, expect) => expect(rows('active', id)[0]));
  log({
    id,
    activations: history.length,
    historical: history.length,
    worker: rows('job', id).length,
    eligible: true,
    withheld: true,
    corruptionRefused: true,
    behindRefused: true,
    concurrentBlocked: true,
    rollback: true,
    released: true,
  });
}
async function run() {
  const admin = controller(),
    other = await connect(candidate());
  try {
    for (const id of pins.keys()) await trial(id, admin, other);
  } finally {
    await other.end();
    await admin.close();
  }
}
run().catch((e) => {
  fail(e);
  console.error(String(e.message).split('\n')[0].slice(0, 113));
});
