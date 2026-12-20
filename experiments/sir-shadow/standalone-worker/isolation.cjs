'use strict';
// This controller is the only comparison code allowed to open both databases.
const path = require('node:path');
const { connect, config } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { assert, dir, fs, fail, log } = require('../publication/common.cjs');
const { profile } = require('./reader.cjs');
const root = path.dirname(dir);
const text = (f) => fs.readFileSync(root + '/' + f, 'utf8').trim();
function role(file) {
  const url = new URL(text(file)),
    cfg = config(root);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, String(cfg.port));
  assert.match(url.pathname, /^\/narys_test_[0-9a-f]{32}$/);
  return {
    host: cfg.host,
    port: cfg.port,
    database: url.pathname.slice(1),
    user: url.username,
    password: url.password,
  };
}
function settings() {
  assert.equal(process.env.NARYS_SHADOW_INDEPENDENT_WRITER, '1');
  assert.equal(path.dirname(fs.realpathSync(root)), path.resolve('experiments/sir-shadow/private'));
  assert.match(path.basename(root), /^standalone\.[A-Za-z0-9]+$/);
  assert.equal(dir, root + '/shadow');
  const cfg = config(root);
  assert.equal(String(cfg.port), process.env.PGPORT);
  const db = (arm) => ({ ...cfg, database: role(arm + '/reader').database });
  const shadow = db('shadow'),
    primary = db('primary');
  assert.notEqual(shadow.database, primary.database);
  return { primary, shadow };
}
async function check(stage, checkOriginal = false) {
  const { shadow, primary } = settings();
  const db = await connect(shadow);
  try {
    const tables = (
      await db.query(`select c.relname as name,c.relkind as kind,
  coalesce(s.n_tup_ins+s.n_tup_upd+s.n_tup_del,0)::int writes from pg_class c join pg_namespace n on c.relnamespace=n.oid
  left join pg_stat_user_tables s on s.relid=c.oid where n.nspname='public' and left(c.relname,4)='sir_' and c.relkind in ('r','p','m','v','f') order by c.relname`)
    ).rows;
    assert.equal((await db.query('show track_counts')).rows[0].track_counts, 'on');
    for (const { name, writes } of tables) {
      assert.match(name, /^sir_[a-z0-9_]+$/);
      assert.equal((await db.query('select 1 from public.' + name + ' limit 1')).rowCount, 0, name);
      assert.equal(writes, 0, name);
    }
    const absent = tables.map((t) => t.name);
    for (const name of [
      'sir_worker_job',
      'sir_completed_revision',
      'sir_revision',
      'sir_snapshot',
      'sir_scene_request',
      'sir_snapshot_verification',
      'sir_record',
      'sir_assertion',
      'sir_retained_excerpt',
      'sir_record_block',
      'sir_resolved_record',
    ])
      assert(absent.includes(name), name);
    const clients = [role('signer/publisher'), role('shadow/reader'), role('shadow/writer')];
    for (const id of pins.keys()) {
      clients.push(config(dir, 'w' + id));
      for (const name of ['job', 'active'])
        clients.push(JSON.parse(text('shadow/native-' + name + id + '.json')));
    }
    let denied = 0,
      insertsDenied = 0;
    for (const [i, c] of clients.entries()) {
      assert.deepEqual([c.host, +c.port, c.database], [shadow.host, shadow.port, shadow.database]);
      const s = await connect(c);
      try {
        if (i < 2) await profile(s, i === 0 ? 'publisher' : 'reader');
        assert.equal(
          (
            await s.query(
              `select not has_database_privilege($1,'connect') and not exists(
      select from pg_class t join pg_namespace n on t.relnamespace=n.oid where n.nspname='public' and left(t.relname,4)='sir_'
       and t.relkind in ('r','p','v','m','f') and (has_any_column_privilege(t.oid,'select,insert,update,references') or has_table_privilege(t.oid,'delete,truncate,trigger'))) as ok`,
              [primary.database],
            )
          ).rows[0].ok,
          true,
        );
        if (checkOriginal) {
          const {
            rows: [r],
          } = await s.query("select has_database_privilege($1,'connect') as granted", [
            config(root).database,
          ]);
          assert.equal(r.granted, false, 'can connect to original compact store');
        }
        for (const { name, kind } of tables) {
          await assert.rejects(s.query('select * from public.' + name + ' limit 1'), {
            code: '42501',
          });
          denied++;
          if (i === 0 && ['r', 'p'].includes(kind)) {
            await s.query('begin');
            try {
              await assert.rejects(s.query('insert into public.' + name + ' default values'), {
                code: '42501',
              });
              insertsDenied++;
            } finally {
              await s.query('rollback');
            }
          }
        }
      } finally {
        await s.end();
      }
    }
    const state = (
      await db.query(`select (select count(*)::int from native.base where valid) bases,
 (select count(*)::int from native.sir_snapshot) headers,(select count(*)::int from native.delivery) deliveries,
 (select count(*)::int from native.sir_scene_request) scenes,
 (select count(*)::int from native.sir_worker_job where state='complete') completed`)
    ).rows[0];
    if (stage === 'empty')
      assert.deepEqual(state, { bases: 0, headers: 0, scenes: 0, deliveries: 0, completed: 0 });
    if (stage === 'initial')
      assert.deepEqual(state, {
        bases: pins.length * 10,
        headers: pins.length * 10,
        scenes: 0,
        deliveries: 0,
        completed: 0,
      });
    return {
      stage,
      absent,
      clients: clients.length,
      denied,
      insertsDenied,
      writes: 0,
      ...state,
      ...(checkOriginal ? { compactDenied: clients.length } : {}),
    };
  } finally {
    await db.end();
  }
}
module.exports = { root, settings, check };
if (require.main === module)
  check(process.argv[2], process.argv[3] === 'source')
    .then(log)
    .catch(fail);
