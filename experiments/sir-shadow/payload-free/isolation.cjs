'use strict';
const fs = require('node:fs');
const { connect, config } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { assert, app, fail, log, SirDraftSchema } = require('../publication/common.cjs');
const { PostgresStructureReads } = app(
  './src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads.ts',
);
const { requireRestricted } = require('./authority.cjs');
const dir = require('node:path').dirname(process.env.OUTPUT);

const name = (arm) =>
  new URL(fs.readFileSync(dir + '/' + arm + '/reader', 'utf8')).pathname.slice(1);
const url = (role) => new URL(fs.readFileSync(dir + '/shadow/' + role, 'utf8'));
async function check(after) {
  const database = name('shadow'),
    control = name('primary');
  assert.notEqual(database, control);
  const db = await connect({ ...config(dir), database });
  try {
    const header = [
      'sir_snapshot',
      'sir_snapshot_verification',
      'sir_snapshot_payload_version',
      'sir_workspace_head',
      'sir_revision',
      'sir_scene_request',
    ];
    const { rows } = await db.query(
      `select c.relname as name from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='public' and c.relkind in ('r','v','m','p') and left(c.relname,4)='sir_' and not c.relname=any($1) order by c.relname`,
      [header],
    );
    for (const { name: t } of rows) {
      assert.match(t, /^sir_[a-z0-9_]+$/);
      assert.equal((await db.query('select 1 from public.' + t + ' limit 1')).rowCount, 0, t);
    }
    for (const table of [
      'sir_record',
      'sir_resolved_record',
      'sir_record_block',
      'sir_retained_excerpt',
      'sir_assertion',
      'sir_association',
      'sir_worker_job',
    ])
      assert(rows.some((r) => r.name === table));
    const {
      rows: [{ scenes }],
    } = await db.query('select count(*)::int as scenes from sir_scene_request');
    if (!after) assert.equal(scenes, 0);
    else assert(scenes > 0);
    const clients = [
      ...['reader', 'writer'].map((p) => {
        const u = url(p);
        return { database, user: u.username, password: u.password };
      }),
    ];
    for (const id of pins.keys())
      for (const w of ['active', 'job'])
        clients.push(
          JSON.parse(fs.readFileSync(dir + '/shadow/native-' + w + id + '.json', 'utf8')),
        );
    let denied = 0;
    for (const c of clients) {
      const session = await connect({ ...config(dir), ...c });
      try {
        assert.equal(
          (await session.query("select has_database_privilege($1,'connect') as ok", [control]))
            .rows[0].ok,
          false,
        );
        for (const { name: t } of rows) {
          await assert.rejects(session.query('select * from public.' + t + ' limit 1'), {
            code: '42501',
          });
          denied++;
        }
      } finally {
        await session.end();
      }
    }
    for (const id of pins.keys()) {
      const viewer = await connect(config(dir + '/shadow', 'w' + id));
      try {
        assert.equal(
          (await viewer.query("select has_table_privilege('compact.scene','select,insert') as ok"))
            .rows[0].ok,
          false,
        );
        assert.equal(
          (await viewer.query("select has_database_privilege($1,'connect') as ok", [control]))
            .rows[0].ok,
          false,
        );
      } finally {
        await viewer.end();
      }
    }
    const broad = await connect({
      ...config(dir),
      database: control,
      user: new URL(fs.readFileSync(dir + '/primary/reader', 'utf8')).username,
      password: new URL(fs.readFileSync(dir + '/primary/reader', 'utf8')).password,
    });
    try {
      assert((await broad.query('select 1 from sir_record limit 1')).rowCount === 1);
    } finally {
      await broad.end();
    }
    await assert.rejects(requireRestricted(db), /invalid authority-only profile/);
    const scoped = require('../publication/common.cjs').connect('reader');
    const restricted = scoped.db;
    try {
      await requireRestricted(restricted.$client);
      await assert.rejects(
        new PostgresStructureReads(restricted, new SirDraftSchema()).requireReadPrivileges(),
        /requires a restricted PostgreSQL/,
      );
    } finally {
      await scoped.close();
    }
    log({
      archivedScenesDenied: pins.length,
      absent: rows.map((r) => r.name),
      scenes,
      denied,
      clients: clients.length,
      disconnected: clients.length + pins.length,
      broadDenied: true,
      legacyDenied: true,
    });
  } finally {
    await db.end();
  }
}
check(process.argv[2] === 'after').catch(fail);
