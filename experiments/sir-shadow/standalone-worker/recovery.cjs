'use strict';
// Destructive probes run only on the disposable independent database.
const {
  app,
  assert,
  log,
  fail,
  shared,
  SirDraftSchema,
  budget,
} = require('../publication/common.cjs');
const { connect } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { withClient, rows, faults } = require('../payload-free/recovery.cjs');
const { settings } = require('./isolation.cjs');
const { key } = require('../independent/publication.cjs');
const { decode } = require('../native-worker/receipt.cjs');
const { dir } = require('../publication/common.cjs');
const { writer, activate, seal } = require('./publish.cjs');
const { PostgresSirStore } = shared('postgres-sir-store');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);

async function trial(id, admin, publisher) {
  const space = 'w' + id,
    workspace = 'active' + id,
    job = rows('active', id)[0];
  const store = new PostgresSirStore(publisher.db, new SirDraftSchema());
  const target = await store.desired(workspace);
  assert.equal(target.origin.revision, job.revision);
  // Probe the final storage check in isolation, using an already signed
  // example and its public header. Neither variant may reach an insert.
  const delivery = await admin.query(
    'select * from native.delivery where workspace=$1 and snapshot=$2',
    [workspace, job.snapshot],
  );
  assert.equal(delivery.rowCount, 1);
  const p = decode(key(dir), delivery.rows[0], space, workspace, job.snapshot);
  const header = { serialize: () => ({ ...p.target.snapshot, analysisMode: 'repository-static' }) };
  const guard = (variant) =>
    PostgresDatabase.transaction(publisher.db, (tx) => seal(tx, variant, p.mode, header));
  await assert.rejects(
    guard({ ...p, delta: { ...p.delta, readable: false } }),
    /unsupported contribution/,
  );
  await assert.rejects(guard({ ...p, binding: p.binding + 'x' }), /unavailable signed base/);
  const apply = (t) =>
    PostgresDatabase.transaction(publisher.db, (tx) => activate(t, job.snapshot, tx));
  await assert.rejects(
    apply({ ...target, generation: target.generation + 1 }),
    /stale publication target/,
  );
  await assert.rejects(
    apply({ ...target, origin: { ...target.origin, revision: rows('job', id)[1].revision } }),
    { name: 'AssertionError' },
  );
  await apply(target);
  await faults(id, { db: { $client: admin } });
  await withClient(id, 'job' + id, async (_, request, expect) => {
    assert.equal((await request()).status, 409);
    for (const entry of rows('job', id)) await expect(entry, true);
  });
  await withClient(id, workspace, async (client, request, expect) => {
    await expect(job);
    const original = await client.db.resolve(workspace, job.snapshot, budget({}));
    assert.equal(original.kind, 'ready');
    // Simulate maintenance with a second session. It must conflict on
    // the exact base row until the publication transaction leaves.
    const touch = () => admin.query('update compact.head set n=n where space=$1', [space]);
    const cancelled = new Error('rollback after activation');
    await admin.query("set lock_timeout='300ms'");
    try {
      await assert.rejects(
        PostgresDatabase.transaction(publisher.db, async (tx) => {
          await activate(target, job.snapshot, tx);
          await assert.rejects(touch(), { code: '55P03' });
          throw cancelled;
        }),
        (e) => e === cancelled,
      );
    } finally {
      await admin.query('reset lock_timeout');
    }
    await expect(job);
    // A logical no-op on a frozen relation must still trip the guard.
    // Never switch a damaged base back on. Test invalidation inside an
    // aborted maintenance transaction, separately for all four relations.
    const invalidation = [];
    for (const table of ['block', 'compat', 'pin', 'head']) {
      await admin.query('begin');
      try {
        const hit = await admin.query(
          `update compact.${table} set space=space where ctid=(select ctid from compact.${table} where space=$1 limit 1)`,
          [space],
        );
        assert.equal(hit.rowCount, 1);
        const count = (
          await admin.query(
            'select count(*)::int as n from native.base where space=$1 and not valid',
            [space],
          )
        ).rows[0].n;
        assert.equal(count, 10);
        invalidation.push([table, count]);
      } finally {
        await admin.query('rollback');
      }
    }
    // With maintenance committed, an earlier successful preflight cannot
    // authorize reads or reactivation. Test a valid unchanged base by
    // toggling availability only, with no change to any signed bytes.
    const change = async (enabled) => {
      const updated = await admin.query(
        'update native.base set valid=$2 where space=$1 and snapshot=(select base from native.delivery where workspace=$3 and snapshot=$4) and valid<>$2',
        [space, enabled, workspace, job.snapshot],
      );
      assert.equal(updated.rowCount, 1);
    };
    let withdrawn = false;
    try {
      const reading = await client.db.read(original.value, budget({}), async () => {
        await change(false);
        withdrawn = true;
        return { kind: 'ready', value: 'must be discarded' };
      });
      assert(withdrawn);
      assert.equal(reading.kind, 'failed');
      await assert.rejects(apply(target), /unavailable signed base/);
      assert.equal((await request(job.snapshot)).status, 404);
      assert.equal(
        (await client.db.read(original.value, budget({}), () => assert.fail('stale base'))).kind,
        'failed',
      );
    } finally {
      if (withdrawn) await change(true);
    }
    await expect(job);
    await client.revoke();
    assert.equal((await request(job.snapshot)).status, 404);
    log({
      id,
      historical: 10,
      withheld: 409,
      signedRevoked: 404,
      corrupt: 503,
      recovered: true,
      stale: true,
      wrong: true,
      unsupported: true,
      binding: true,
      retry: true,
      blocked: true,
      invalidation,
      interruptedRead: true,
      unavailable: 404,
      revoked: 404,
    });
  });
}
async function run() {
  const cfg = settings();
  const admin = await connect(cfg.shadow),
    publisher = writer();
  try {
    for (const id of process.argv[2] === undefined ? pins.keys() : [Number(process.argv[2])]) {
      assert(pins[id]);
      await trial(id, admin, publisher);
    }
  } finally {
    await admin.end();
    await publisher.close();
  }
}
run().catch((e) => {
  fail(e);
  console.error(String(e.message).split('\n')[0].slice(0, 123));
});
