'use strict';
// Destructive probes in the disposable read candidate only. No application
// connection receives the controller or compact administrator credentials.
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const {
  dir,
  app,
  shared,
  SirDraftSchema,
  budget,
  assert,
  log,
  fail,
  fs,
} = require('../publication/common.cjs');
const { PostgresSirStore } = shared('postgres-sir-store');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { pins } = require('../independent/worker.cjs');
const { config, connect } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { application } = require('../integration/application.cjs');
const { lines } = require('../integration/control.cjs');
const { send } = require('../integration/routes.cjs');
const root = path.dirname(dir);
const rows = (kind, id) => lines(dir + '/' + kind + '-' + id + '.jsonl');
async function withClient(id, workspace, act) {
  const space = 'w' + id,
    secret = randomBytes(32).toString('hex');
  const client = await application(
    config(dir, space),
    key(dir),
    space,
    secret,
    'shadow',
    workspace,
  );
  try {
    const request = (snapshot) =>
      send(
        client,
        secret,
        'overview',
        'overview?' +
          new URLSearchParams({ scope: 'overview', ...(snapshot && { snapshotId: snapshot }) }),
      );
    const expect = async (row, explicit = false) => {
      const response = await request(explicit ? row.snapshot : undefined);
      assert.equal(response.status, 200);
      const page = await response.json();
      assert.equal(page.snapshotId, row.snapshot);
      assert.equal(page.revision, row.revision);
    };
    await act(client, request, expect);
  } finally {
    await client.close();
  }
}
async function activations(id, admin, compact) {
  const space = 'w' + id,
    store = new PostgresSirStore(admin.db, new SirDraftSchema());
  const history = rows('control', id);
  const desired = await store.desired(space);
  assert.equal(desired.origin.revision, history.at(-1).revision);
  await withClient(id, space, async (client, request, expect) => {
    let old = history.at(-1),
      previous = desired;
    await expect(old);
    const stale = { name: 'StaleSnapshotPublication' };
    const resolve = (row) => client.db.resolve(space, row.snapshot, budget({}));
    // A preflight check suffices to expose a missing pin in this test. It
    // cannot make two independent database transactions atomic.
    const activate = async (target, row) => {
      if ((await resolve(row)).kind !== 'ready') throw new Error('missing compact pin');
      await store.activate(target, row.snapshot);
    };
    const cancel = new Error('cancel activation');
    for (const [n, row] of history.entries()) {
      const target = await store.request(space, {
        repository: desired.origin.repository,
        revision: row.revision,
      });
      await assert.rejects(store.activate(previous, old.snapshot), stale);
      await assert.rejects(store.activate(target, old.snapshot), stale);
      if (n === 0) {
        await assert.rejects(
          PostgresDatabase.transaction(admin.db, async (tx) => {
            await store.activate(target, row.snapshot, tx);
            await expect(old);
            throw cancel;
          }),
          (error) => error === cancel,
        );
        await expect(old);
      }
      if (n === 1) {
        // Model a restored compact database lagging its authority by some
        // revisions. Does a valid metadata seal alone protect activation?
        const tip = history.at(-1).n;
        const move = async (from, to) =>
          assert.equal(
            (
              await compact.query('update compact.head set n=$1 where space=$2 and n=$3', [
                to,
                space,
                from,
              ])
            ).rowCount,
            1,
          );
        await move(tip, 0);
        try {
          assert.equal((await resolve(row)).kind, 'failed');
          assert.equal((await request(row.snapshot)).status, 404);
          await assert.rejects(
            PostgresDatabase.transaction(admin.db, async (tx) => {
              await store.activate(target, row.snapshot, tx);
              throw cancel;
            }),
            (error) => error === cancel,
          );
          await assert.rejects(activate(target, row), /missing compact pin/);
          await expect(old);
        } finally {
          await move(0, tip);
        }
      }
      await activate(target, row);
      await store.activate(target, row.snapshot);
      await expect(row);
      await expect(old, true);
      previous = target;
      old = row;
    }
    await client.revoke();
    assert.equal((await request(old.snapshot)).status, 404);
  });
  return {
    generations: history.length,
    rollback: true,
    stale: history.length,
    wrong: history.length,
    retries: history.length,
    historical: history.length,
    missingPin: { headerAccepted: true, committed: false, guardRefused: true },
    revoked: true,
  };
}
async function faults(id, admin) {
  const workspace = 'job' + id,
    job = rows('job', id)[0],
    pool = admin.db.$client;
  const single = async (sql, args) => {
    const r = await pool.query(sql, args);
    assert.equal(r.rowCount, 1);
    return r.rows[0];
  };
  return withClient(id, workspace, async (client, request, expect) => {
    await expect(job, true);
    const control = budget({});
    const original = await client.db.resolve(workspace, job.snapshot, control);
    assert.equal(original.kind, 'ready');
    assert.equal((await client.db.resolve('active' + id, job.snapshot, budget({}))).kind, 'failed');
    const deny = async () => {
      assert.equal((await request(job.snapshot)).status, 404);
      assert.equal(
        (await client.db.read(original.value, budget({}), () => assert.fail('stale authority')))
          .kind,
        'failed',
      );
    };
    const toggle = (enabled) =>
      single('update native.principal set enabled=$1 where workspace=$2 and enabled<>$1', [
        enabled,
        workspace,
      ]);
    await toggle(false);
    try {
      await deny();
    } finally {
      await toggle(true);
    }
    await expect(job, true);
    const args = [workspace, job.snapshot];
    const saved = await single(
      'select signature from native.delivery where workspace=$1 and snapshot=$2',
      args,
    );
    const replace = (bytes) =>
      single('update native.delivery set signature=$3 where workspace=$1 and snapshot=$2', [
        ...args,
        bytes,
      ]);
    const damaged = Buffer.from(saved.signature);
    damaged[0] ^= 1;
    await replace(damaged);
    try {
      const response = await request(job.snapshot);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'reader-unavailable' });
    } finally {
      await replace(saved.signature);
    }
    await expect(job, true);
    assert.equal((await request()).status, 409);
  });
}
function candidate() {
  assert.equal(process.env.NARYS_SHADOW_PAYLOAD_FREE, '1');
  assert.equal(path.dirname(fs.realpathSync(root)), path.resolve('experiments/sir-shadow/private'));
  assert.match(path.basename(root), /^payload-free\.[a-zA-Z0-9]+$/);
  assert.equal(dir, root + '/shadow');
  const settings = config(root),
    url = new URL(fs.readFileSync(dir + '/reader', 'utf8'));
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, String(settings.port));
  assert.match(url.pathname, /^\/narys_test_[0-9a-f]{32}$/);
  assert.notEqual(
    url.pathname,
    new URL(fs.readFileSync(root + '/primary/reader', 'utf8')).pathname,
  );
  return { ...settings, database: url.pathname.slice(1) };
}
function controller() {
  const cfg = candidate(),
    url = new URL('postgresql://127.0.0.1');
  url.port = String(cfg.port);
  url.pathname = cfg.database;
  url.username = cfg.user;
  url.password = cfg.password;
  return PostgresDatabase.open(url.href);
}
async function run() {
  const admin = controller(),
    compact = await connect(config(root));
  try {
    const {
      rows: [r],
    } = await admin.db.$client.query(
      'select (select count(*) from native.origin_key) as origins,exists(select from sir_record) as records',
    );
    assert(Number(r.origins) > 0 && !r.records);
    for (const id of pins.keys()) {
      await faults(id, admin);
      const history = await activations(id, admin, compact);
      log({
        id,
        history,
        crossWorkspaceDenied: true,
        signedDelivery: { revoked: true, corrupt: 503, recovered: true, withheld: 409 },
      });
    }
  } finally {
    await admin.close();
    await compact.end();
  }
}
module.exports = { candidate, controller, withClient, rows, faults };
if (require.main === module)
  run().catch((e) => {
    fail(e);
    console.error(String(e.message).split('\n')[0].slice(0, 110));
  });
