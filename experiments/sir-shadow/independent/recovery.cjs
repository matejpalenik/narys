'use strict';
// A separate disposable database in the trial cluster. Abrupt exits do not
// enter a catch/finally or issue a rollback on the writer connection.
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { config, connect, empty, decode } = require('./database.cjs');
const { publish, key } = require('./publication.cjs');
const { bundle } = require('./bundle.cjs');
const { verify } = require('./repeat.cjs');
const { pins, digest } = require('./worker.cjs');
const { application } = require('./application.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const shadow = (lab, database, space) => ({ ...config(lab, space), database });
async function job(lab) {
  const root = path.join(lab, 'worker');
  const { record, rows } = await verify(path.join(root, '0'), 0, pins[0], root, digest);
  return bundle(lab, 0, record, rows, 0, fs.mkdtempSync(path.join(lab, 'recover-')) + '/pages');
}
async function terminate(lab, database, fault) {
  const db = await connect(shadow(lab, database));
  await publish(db, key(lab), await job(lab), async (stage) => {
    if (stage === fault) process.exit(51);
  });
  process.exitCode = 2;
}
async function run(lab) {
  const database = 'recovery_' + randomBytes(6).toString('hex');
  const admin = await connect(config(lab));
  await empty(admin);
  const expected = decode(
    key(lab),
    (await admin.query("select * from compact.pin where space='w0' and n=0")).rows[0],
  );
  await admin.query('create database ' + database);
  await admin.end();
  const db = await connect(shadow(lab, database));
  const create = fs
    .readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
    .replace('create role browsers nologin;', '');
  await db.query(create);
  await db.query(
    "insert into compact.permit(space,principal) values('w0','visitor_0');insert into compact.head(space) values('w0')",
  );
  const reader = await connect(shadow(lab, database, 'w0'));
  const stages = ['manifest', 'content', 'index', 'advance'];
  for (const fault of stages) {
    const r = spawnSync(process.execPath, [...process.execArgv, __filename, lab, database, fault], {
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 51, 'unexpected writer exit ' + r.status);
    const check = await reader.query(
      'select n,(select count(*)::int from compact.pin) as visible,(select count(*)::int from compact.block) as durable from compact.head',
    );
    assert.deepEqual(check.rows, [{ n: -1, visible: 0, durable: 0 }]);
  }
  const j = await job(lab),
    other = await connect(shadow(lab, database));
  const race = await Promise.all([db, other].map((conn) => publish(conn, key(lab), j)));
  assert.equal(race.filter((v) => v.duplicate).length, 1);
  j.close();
  await other.end();
  const stored = decode(key(lab), (await reader.query('select * from compact.pin')).rows[0]);
  assert.deepEqual(stored, expected);
  const secret = randomBytes(32).toString('hex');
  const a = await application(shadow(lab, database, 'w0'), key(lab), 'w0', secret);
  try {
    const c = budget({}),
      target = (await a.db.resolve('w0', stored.snapshot, c)).value;
    assert.equal((await a.db.resolve('w1', stored.snapshot, c)).kind, 'failed');
    assert.equal((await a.db.resolve('w0', stored.snapshot + '!', c)).kind, 'failed');
    const stale = structuredClone(target);
    stale.seal.payloadVersion = '100';
    assert.equal((await a.db.read(stale, c, () => assert.fail())).kind, 'failed');
    const q = () =>
      a.endpoint.overview(
        new Request('http://127.0.0.1/overview?scope=overview', {
          headers: { authorization: 'Bearer ' + secret },
        }),
        'w0',
      );
    assert.equal((await q()).status, 200);
    assert.equal(
      (await a.endpoint.overview(new Request('http://127.0.0.1/overview?scope=overview'), 'w0'))
        .status,
      404,
    );
    const issued = { sceneId: 'rehydration-test', request: { scope: 'diagnostic' } };
    assert.equal((await a.db.rememberIssued(target, issued, c)).kind, 'ready');
    assert.equal((await a.db.rememberIssued(target, { ...issued, request: {} }, c)).kind, 'failed');
    const revoke = await a.db.read(target, c, async (r) => {
      assert.equal(r.snapshot.snapshotId, stored.snapshot);
      await db.query('update compact.permit set enabled=false');
      return { kind: 'ready', value: 'must not escape' };
    });
    assert.equal(revoke.kind, 'failed');
    assert.equal((await q()).status, 404);
    const denied = [
      () => a.db.activeSnapshotId('w0', c),
      () => a.db.resolve('w0', stored.snapshot, c),
      () => a.db.issuedRequest('w0', stored.snapshot, issued.sceneId, c),
      () => a.db.retainedExcerpt(target, {}, c),
      () => a.db.rememberIssued(target, issued, c),
      () => a.db.read(target, c, () => assert.fail()),
    ];
    for (const query of denied) assert.equal((await query()).kind, 'failed');
    for (const table of ['block', 'compat', 'pin', 'head', 'scene'])
      assert.equal((await reader.query('select 1 from compact.' + table + ' limit 1')).rowCount, 0);
    await db.query('update compact.permit set enabled=true');
    assert.equal((await q()).status, 200);
    for (const [table, k] of [
      ['block', stored.root],
      ['compat', stored.cache.shards[2]],
    ]) {
      const args = [Buffer.from(k, 'hex')];
      const before = (await db.query('select v from compact.' + table + ' where key=$1', args))
        .rows[0].v;
      try {
        await db.query('update compact.' + table + ' set v=$2 where key=$1', [
          ...args,
          Buffer.alloc(11),
        ]);
        const broken = await q().catch(() => undefined);
        assert(broken === undefined || broken.status >= 400, 'corruption disclosed');
      } finally {
        await db.query('update compact.' + table + ' set v=$2 where key=$1', [...args, before]);
      }
      assert.equal((await q()).status, 200);
    }
    let callerRecovery;
    if (stored.cache.callers) {
      const seed = JSON.parse(
        fs.readFileSync(path.join(lab, 'oracle-0.jsonl'), 'utf8').split('\n')[0],
      );
      assert.equal(seed.plan.snapshotId, stored.snapshot);
      callerRecovery = await require('../callers/recovery.cjs').exercise(
        a,
        db,
        stored,
        seed.plan.callee,
      );
    }
    console.log(
      JSON.stringify({
        callerRecovery,
        exits: stages,
        concurrent: 2,
        duplicates: 1,
        cleanManifest: true,
        wrongScope: true,
        revocationPaths: 6,
        midReadRevoked: true,
        corruptionPaths: 2,
        restored: true,
      }),
    );
  } finally {
    await a.close();
    await reader.end();
    await db.end();
  }
}
const [lab, database, fault] = process.argv.slice(2);
(fault ? terminate(lab, database, fault) : run(lab)).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      .split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 3),
  );
  process.exit(1);
});
