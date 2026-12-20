'use strict';
// A separate physical restore, after completion of the split-database trial.
// Reuse the compact schema, permissions, signed pins and blocks unchanged.
// No application credentials are upgraded to publisher credentials.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { candidate } = require('./recovery.cjs');
const { config, connect } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { dir, assert, log, fail, fs } = require('../publication/common.cjs');
const root = path.dirname(dir);
async function run() {
  const dst = candidate(),
    src = config(root);
  assert.notEqual(src.database, dst.database);
  const target = await connect(dst);
  try {
    const {
      rows: [r],
    } = await target.query(
      "select to_regnamespace('compact') is null as fresh, (select count(*) from native.origin_key) as origins,exists(select from sir_record) as records",
    );
    assert(r.fresh && Number(r.origins) > 0 && !r.records);
    const command = (name, args) =>
      execFileSync(path.join(process.env.PGBIN, name), args, {
        env: {
          PATH: process.env.PATH,
          PGUSER: src.user,
          PGPASSWORD: src.password,
          PGHOST: src.host,
          PGPORT: String(src.port),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    const file = root + '/compact.pgdump';
    assert(!fs.existsSync(file));
    command('pg_dump', [
      '-Fc',
      '-Z0',
      '--schema=compact',
      '--exclude-table-data=compact.scene',
      '-f',
      file,
      src.database,
    ]);
    command('pg_restore', ['--exit-on-error', '--single-transaction', '-d', dst.database, file]);
    await target.query('revoke all on compact.scene from browsers');
    await target.query('grant connect on database ' + dst.database + ' to browsers');
    await target.query(
      'alter table native.delivery add foreign key(space,base) references compact.pin(space,snapshot)',
    );
    assert.equal((await target.query('select 1 from compact.scene limit 1')).rowCount, 0);
    for (const id of pins.keys()) {
      const settings = { ...config(dir, 'w' + id), database: dst.database };
      const v = await connect(settings);
      try {
        const {
          rows: [x],
        } = await v.query(
          `select count(*)::int as total,bool_and(space=$1) as own,
      has_table_privilege('compact.scene','select,insert') as scenes,
      has_table_privilege('public.sir_record','select') as legacy,
      has_table_privilege((select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='native' and c.relname='delivery'),'select') as overlay from compact.pin`,
          ['w' + id],
        );
        assert.deepEqual(x, { total: 10, own: true, scenes: false, legacy: false, overlay: false });
      } finally {
        await v.end();
      }
      // Only the isolated copy's connection settings change. All subsequent
      // readers, including the offline replay, now use the same physical data.
      const login = dir + '/w' + id + '.json';
      fs.renameSync(login, login + '.separate');
      fs.writeFileSync(login, JSON.stringify(settings), { flag: 'wx', mode: 0o600 });
    }
    log({
      pins: (await target.query('select count(*)::int as n from compact.pin')).rows[0].n,
      readers: pins.length,
      scenes: 0,
      deliveryForeignKey: true,
    });
  } finally {
    await target.end();
  }
}
run().catch((e) => {
  fail(e);
  console.error(
    e.stderr?.toString().slice(0, 128) ?? String(e.message).split('\n')[0].slice(0, 123),
  );
});
