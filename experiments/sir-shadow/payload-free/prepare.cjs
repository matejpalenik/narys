'use strict';
// Provisioning uses the disposable clone administrator. App reads use separate roles.
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const { connect, config, transaction } = require('../independent/database.cjs');
const { pins } = require('../independent/worker.cjs');
const root = process.env.OUTPUT,
  old = process.argv[2],
  dbConfig = config(root);
const text = (f) => fs.readFileSync(f, 'utf8').trim();
const save = (file, data) => fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
const hex = (n) => randomBytes(n).toString('hex');
const original = new URL(text(old + '/reader'));
const source = original.pathname.slice(1);
const target = 'narys_test_' + hex(16);
const tables = [
  'architecture_workspace',
  'sir_revision',
  'sir_workspace_head',
  'sir_snapshot',
  'sir_snapshot_verification',
  'sir_snapshot_payload_version',
];
const main = async () => {
  const children = path.resolve('experiments/sir-shadow/private') + '/';
  for (const d of [old, root]) assert(fs.realpathSync(d).startsWith(children));
  assert.match(path.basename(root), /^payload-free\.[a-zA-Z0-9]+$/);
  assert.equal(original.hostname, '127.0.0.1');
  assert.equal(original.port, text(old + '/pg/port'));
  assert.notEqual(original.port, String(dbConfig.port));
  assert.equal(String(dbConfig.port), process.env.PGPORT);
  assert.equal(fs.existsSync(old + '/pg/data/postmaster.pid'), false);
  assert.match(source, /^narys_test_[0-9a-f]{32}$/);
  for (const dir of ['primary', 'shadow']) {
    const base = root + '/' + dir;
    fs.mkdirSync(base);
    fs.copyFileSync(old + '/verify.pem', base + '/verify.pem');
    fs.mkdirSync(base + '/worker');
    fs.cpSync(old + '/artifacts', base + '/artifacts', { recursive: true });
    for (const id of pins.keys()) {
      fs.mkdirSync(base + '/worker/' + id);
      fs.copyFileSync(
        old + '/worker/' + id + '/target.json',
        base + '/worker/' + id + '/target.json',
      );
      for (const prefix of ['oracle', 'job', 'active', 'control'])
        fs.copyFileSync(
          old + '/' + prefix + '-' + id + '.jsonl',
          base + '/' + prefix + '-' + id + '.jsonl',
        );
      const login = JSON.parse(text(old + '/w' + id + '.json'));
      assert.equal(login.host, '127.0.0.1');
      save(base + '/w' + id + '.json', JSON.stringify({ ...login, port: dbConfig.port }));
    }
  }
  const db = await connect(dbConfig);
  const control = await connect({ ...dbConfig, database: source });
  const primary = [];
  for (const purpose of ['reader', 'writer']) {
    const url = new URL(text(old + '/' + purpose));
    assert.equal(url.hostname, original.hostname);
    assert.equal(url.pathname, original.pathname);
    assert.match(url.username, new RegExp('^narys_' + purpose + '_[0-9a-f]{32}$'));
    primary.push(url.username);
    url.port = String(dbConfig.port);
    save(root + '/primary/' + purpose, url.href);
  }
  try {
    // Previous compact scenes are outside the inputs to this experiment.
    await db.query('revoke all on compact.scene from browsers');
    await db.query('create database ' + target + ' template template0');
    await db.query('revoke connect on database ' + target + ' from public');
    // No candidate login can connect to the database containing primary facts.
    await db.query('revoke connect on database ' + source + ' from public');
    await db.query('grant connect on database ' + source + ' to ' + primary.join(','));
    const client = await connect({ ...dbConfig, database: target });
    try {
      function run(program, ...args) {
        const env = {
          PATH: process.env.PATH,
          PGUSER: dbConfig.user,
          PGPASSWORD: dbConfig.password,
          PGHOST: dbConfig.host,
          PGPORT: String(dbConfig.port),
        };
        execFileSync(path.join(process.env.PGBIN, program), args, {
          env,
          stdio: ['ignore', 'ignore', 'pipe'],
        });
      }
      const schema = root + '/schema.pgdump',
        data = root + '/authority.pgdump';
      run('pg_dump', '-Fc', '--no-acl', '--schema-only', '-f', schema, source);
      run(
        'pg_dump',
        '-Fc',
        '--no-acl',
        '--data-only',
        '-f',
        data,
        ...[...tables.map((t) => 'public.' + t), 'native.delivery', 'native.principal'].flatMap(
          (t) => ['-t', t],
        ),
        source,
      );
      function restore(file, part) {
        run('pg_restore', '--exit-on-error', '--no-acl', '-d', target, '--section=' + part, file);
      }
      restore(schema, 'pre-data');
      restore(data, 'data');
      // A sealed primary header references sir_record. Rebind this one key to
      // independently authenticated IDs. The other constraints stay intact.
      const toc = execFileSync(path.join(process.env.PGBIN, 'pg_restore'), ['-l', schema], {
        encoding: 'utf8',
      }).split('\n');
      const key = toc.filter((x) =>
        x.includes(' FK CONSTRAINT public sir_snapshot sir_snapshot_source_record_fk '),
      );
      assert.equal(key.length, 1);
      const list = root + '/restore.list';
      save(list, toc.filter((x) => x !== key[0]).join('\n'));
      run(
        'pg_restore',
        '--exit-on-error',
        '--no-acl',
        '-d',
        target,
        '--section=post-data',
        '-L',
        list,
        schema,
      );
      const keys = await require('./origins.cjs').originKeys(root, client);
      const statuses = (
        await control.query(
          "select workspace_id,revision_identifier,state,outcome_json->>'eligibility' as eligibility from sir_worker_job",
        )
      ).rows;
      await transaction(client, async () => {
        await client.query(
          'create table native.status(workspace_id text, revision_identifier text, state text, eligibility text, primary key(workspace_id,revision_identifier))',
        );
        for (const r of statuses)
          await client.query('insert into native.status values($1,$2,$3,$4)', [
            r.workspace_id,
            r.revision_identifier,
            r.state,
            r.eligibility,
          ]);
        for (const purpose of ['reader', 'writer']) {
          const role = 'narys_' + purpose + '_' + hex(16),
            password = hex(32);
          await client.query(`create role ${role} login password '${password}';
       grant connect on database ${target} to ${role};
       grant usage on schema public to ${role};
       grant select on architecture_workspace to ${role}`);
          if (purpose === 'reader') {
            await client.query(`grant usage on schema native to ${role};
       grant select on native.status,sir_snapshot,sir_snapshot_verification,sir_snapshot_payload_version,sir_workspace_head to ${role};
       grant select,insert on sir_scene_request to ${role};
       grant select(id,user_id,expires_at) on "session" to ${role};
       grant select(account_id,user_id,provider_id) on account to ${role};
       grant select on workspace_grant,repository_access_verification to ${role}`);
          } else {
            // Fixture login may seed and revoke test sessions only.
            await client.query(`grant insert on "user","session" to ${role};
       grant select,insert,delete on workspace_grant to ${role};
       grant select,insert,update on repository_access_verification to ${role}`);
          }
          save(
            root + '/shadow/' + purpose,
            'postgresql://' + role + ':' + password + '@127.0.0.1:' + dbConfig.port + '/' + target,
          );
        }
        const grants = (await client.query('select workspace,principal from native.principal'))
          .rows;
        for (const { workspace, principal } of grants) {
          assert.match(workspace, /^[a-zA-Z0-9_-]+$/);
          assert.match(principal, /^native_[a-f0-9]{48}$/);
          const settings = JSON.parse(text(old + '/native-' + workspace + '.json'));
          assert.equal(settings.user, principal);
          assert.equal(settings.database, source);
          await client.query(`grant connect on database ${target} to ${principal};
      grant usage on schema native to ${principal};
      grant select on native.principal,native.delivery to ${principal}`);
          save(
            root + '/shadow/native-' + workspace + '.json',
            JSON.stringify({ ...settings, port: dbConfig.port, database: target }),
          );
        }
      });
      for (const table of [...tables, 'native.delivery']) {
        const count = 'select count(*)::int as n from ' + table;
        assert.deepEqual((await client.query(count)).rows, (await control.query(count)).rows);
      }
      console.log(
        JSON.stringify({ keys, statuses: statuses.length, authorityTables: tables.length }),
      );
    } finally {
      await client.end();
    }
  } finally {
    await control.end();
    await db.end();
  }
};
main().catch((e) => {
  console.error(
    e.code ?? e.name,
    e.stderr?.toString().slice(0, 200) ??
      e.stack
        .split('\n')
        .filter((l) => l.trim().startsWith('at '))
        .slice(0, 2),
  );
  process.exitCode = 1;
});
