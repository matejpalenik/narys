'use strict';
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { fs, assert, log, fail, dir: root } = require('../publication/common.cjs');
const { config, connect, transaction } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const { key } = require('../independent/publication.cjs');
const { load } = require('./base.cjs');
const old = process.argv[2],
  shadow = root + '/shadow',
  left = root + '/primary';
const text = (f) => fs.readFileSync(f, 'utf8').trim();
const save = (name, data) =>
  fs.writeFileSync(shadow + '/' + name, data, { mode: 0o600, flag: 'wx' });
const hex = (n) => randomBytes(n).toString('hex');
async function setup(source) {
  const parent = path.resolve('experiments/sir-shadow/private');
  for (const d of [old, root]) assert.equal(path.dirname(fs.realpathSync(d)), parent);
  assert.match(path.basename(root), /^standalone\.[a-zA-Z0-9]+$/);
  assert(!fs.existsSync(old + '/pg/data/postmaster.pid'));
  const cfg = config(root),
    primary = new URL(text(old + '/reader'));
  assert.equal(primary.hostname, '127.0.0.1');
  assert.equal(primary.port, text(old + '/pg/port'));
  assert.notEqual(+primary.port, cfg.port);
  assert.equal(String(cfg.port), process.env.PGPORT);
  const src = primary.pathname.slice(1),
    dst = 'narys_test_' + hex(16);
  assert.match(src, /^narys_test_[0-9a-f]{32}$/);
  for (const dir of [left, shadow]) {
    fs.mkdirSync(dir);
    fs.mkdirSync(dir + '/worker');
    if (!source || dir === left) fs.copyFileSync(old + '/verify.pem', dir + '/verify.pem');
    for (const id of pins.keys()) {
      fs.mkdirSync(dir + '/worker/' + id);
      for (const name of ['target.json', 'revisions'])
        fs.copyFileSync(old + '/worker/' + id + '/' + name, dir + '/worker/' + id + '/' + name);
      if (source && dir === shadow) continue;
      for (const name of ['control', 'oracle', ...(dir === left ? ['job', 'active'] : [])])
        fs.copyFileSync(
          old + '/' + name + '-' + id + '.jsonl',
          dir + '/' + name + '-' + id + '.jsonl',
        );
    }
  }
  fs.cpSync(old + '/artifacts', left + '/artifacts', { recursive: true });
  fs.mkdirSync(root + '/signer');
  if (source) source.createIssuer(root, save);
  else fs.copyFileSync(old + '/issuer.pem', root + '/signer/issuer.pem');
  const primaryRoles = [];
  for (const purpose of ['reader', 'writer']) {
    const u = new URL(text(old + '/' + purpose));
    assert.equal(u.hostname, primary.hostname);
    assert.equal(u.pathname, primary.pathname);
    assert.match(u.username, new RegExp('^narys_' + purpose + '_[0-9a-f]{32}$'));
    primaryRoles.push(u.username);
    u.port = String(cfg.port);
    fs.writeFileSync(left + '/' + purpose, u.href, { mode: 0o600, flag: 'wx' });
  }
  const db = await connect(cfg);
  try {
    if (source) {
      assert.match(cfg.database, /^[a-zA-Z0-9_]+$/);
      await db.query('revoke connect on database ' + cfg.database + ' from public');
    }
    await db.query('revoke connect on database ' + src + ' from public');
    await db.query('grant connect on database ' + src + ' to ' + primaryRoles.join(','));
    await db.query('create database ' + dst + ' template template0');
    await db.query('revoke connect on database ' + dst + ' from public');
  } finally {
    await db.end();
  }
  const pg = (name, args) =>
    execFileSync(path.join(process.env.PGBIN, name), args, {
      env: {
        PATH: process.env.PATH,
        PGUSER: cfg.user,
        PGPASSWORD: cfg.password,
        PGHOST: cfg.host,
        PGPORT: String(cfg.port),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
  for (const [name, database, options] of [
    ['app', src, ['--schema-only', '--no-acl', '--exclude-schema=native']],
    [
      'compact',
      cfg.database,
      ['--schema=compact', source ? '--schema-only' : '--exclude-table-data=compact.scene'],
    ],
  ]) {
    const archive = root + '/' + name + '.dump';
    pg('pg_dump', ['-Fc', '-Z0', ...options, '-f', archive, database]);
    pg('pg_restore', ['--single-transaction', '--exit-on-error', '-d', dst, archive]);
  }
  const target = await connect({ ...cfg, database: dst });
  try {
    await target.query(fs.readFileSync(__dirname + '/../native-worker/schema.sql', 'utf8'));
    await target.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));
    await target.query('revoke all on compact.scene from browsers');
    await target.query('grant connect on database ' + dst + ' to browsers');
    const roles = {};
    for (const purpose of ['reader', 'writer', 'publisher']) {
      const u = 'narys_' + purpose + '_' + hex(16),
        password = hex(32);
      roles[purpose] = u;
      await target.query(`create role ${u} login password '${password}';
    alter role ${u} in database ${dst} set search_path=native,public;
    grant connect on database ${dst} to ${u};
    grant usage on schema public,native to ${u};
    grant select on public.architecture_workspace to ${u}`);
      const name = purpose === 'publisher' ? root + '/signer/publisher' : shadow + '/' + purpose;
      fs.writeFileSync(
        name,
        'postgresql://' + u + ':' + password + '@127.0.0.1:' + cfg.port + '/' + dst,
        { flag: 'wx', mode: 0o600 },
      );
    }
    const { reader, writer, publisher } = roles;
    await target.query(`grant select on native.status,native.sir_snapshot,native.base,native.sir_workspace_head to ${reader};
    grant select,insert on native.sir_scene_request to ${reader};
    grant select(id,user_id,expires_at) on public."session" to ${reader};
    grant select(account_id,user_id,provider_id) on public.account to ${reader};
    grant select on public.workspace_grant,public.repository_access_verification to ${reader};
    grant insert on public."user",public."session" to ${writer};
    grant select,insert,delete on public.workspace_grant to ${writer};
    grant select,insert,update on public.repository_access_verification to ${writer};
    grant select on native.base,public.merge_integration to ${publisher};
    grant update(fence) on native.base to ${publisher};
    grant usage on sequence native.snapshot_keys to ${publisher};
    grant insert on public.architecture_workspace to ${publisher};
    grant insert,select on native.delivery,native.sir_snapshot,native.sir_revision to ${publisher};
    grant insert,select,update on public.merge_scan,native.sir_worker_job,native.sir_completed_revision,native.sir_workspace_head to ${publisher};
    create policy writer_read on native.delivery for select to ${publisher} using(true);
    create policy writer_insert on native.delivery for insert to ${publisher} with check(true)`);
    if (source) await source.install(target, publisher);
    for (const id of pins.keys()) {
      const space = 'w' + id,
        viewer = JSON.parse(text(old + '/' + space + '.json'));
      assert.equal(viewer.host, '127.0.0.1');
      viewer.port = cfg.port;
      fs.writeFileSync(left + '/' + space + '.json', JSON.stringify(viewer), {
        flag: 'wx',
        mode: 0o600,
      });
      if (source) await source.provision(target, space, viewer);
      save(space + '.json', JSON.stringify({ ...viewer, database: dst }));
      for (const prefix of ['job', 'active']) {
        const workspace = prefix + id,
          principal = 'native_' + hex(24),
          password = hex(24);
        await target.query(`create role ${principal} login password '${password}';
     grant connect on database ${dst} to ${principal};grant usage on schema native to ${principal};
     grant select on native.principal,native.delivery to ${principal}`);
        await target.query(
          'insert into native.principal(workspace,space,principal) values ($1,$2,$3)',
          [workspace, space, principal],
        );
        save(
          'native-' + workspace + '.json',
          JSON.stringify({
            host: cfg.host,
            port: cfg.port,
            database: dst,
            user: principal,
            password,
          }),
        );
      }
    }
    if (source) return log(await source.empty(target));
    const stats = await transaction(target, () =>
      load(target, old, key(shadow), save, pins.length),
    );
    log(stats);
  } finally {
    await target.end();
  }
}
module.exports = { setup };
if (require.main === module)
  setup().catch((e) => {
    fail(e);
    console.error(
      e.stderr?.toString().slice(0, 164) ?? String(e.message).split('\n')[0].slice(0, 133),
    );
  });
