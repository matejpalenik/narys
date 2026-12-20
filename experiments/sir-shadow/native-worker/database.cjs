'use strict';
const { randomBytes } = require('node:crypto');
const { connect, config, transaction } = require('../independent/database.cjs');
const { assert, dir, fs, write, fail } = require('../publication/common.cjs');
const { pins } = require('../independent/worker.cjs');

const credentials = new URL(fs.readFileSync(dir + '/writer', 'utf8'));
const database = credentials.pathname.slice(1);
assert.match(database, /^narys_test_[0-9a-f]{32}$/);
assert.equal(credentials.hostname, '127.0.0.1');
assert.equal(credentials.port, process.env.PGPORT);
const writer = credentials.username;
assert.match(writer, /^narys_writer_[0-9a-f]{32}$/);
const token = () => randomBytes(24).toString('hex');
const admin = () => connect({ ...config(dir), database });
function visitor(workspace) {
  assert.match(workspace, /^[a-zA-Z0-9_-]+$/);
  const settings = JSON.parse(fs.readFileSync(dir + '/native-' + workspace + '.json', 'utf8'));
  assert.equal(settings.database, database);
  assert.equal(settings.host, '127.0.0.1');
  assert.equal(String(settings.port), process.env.PGPORT);
  assert.match(settings.user, /^native_[a-f0-9]{48}$/);
  return connect(settings);
}

async function setup() {
  const db = await admin();
  try {
    await transaction(db, async () => {
      await db.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));
      await db.query(`grant usage on schema native to ${writer};
 grant insert,select on native.delivery to ${writer};
 create policy writer_read on native.delivery for select to ${writer} using(true);
 create policy writer_insert on native.delivery for insert to ${writer} with check(true)`);
      for (const id of pins.keys())
        for (const prefix of ['job', 'active']) {
          const workspace = prefix + id,
            space = 'w' + id;
          const user = 'native_' + token(),
            password = token();
          await db.query(`create role ${user} login password '${password}';
    grant usage on schema native to ${user};
    grant select on native.principal,native.delivery to ${user}`);
          await db.query(
            'insert into native.principal(workspace,space,principal) values ($1,$2,$3)',
            [workspace, space, user],
          );
          write(
            'native-' + workspace + '.json',
            JSON.stringify({
              host: '127.0.0.1',
              port: Number(credentials.port),
              database,
              user,
              password,
            }),
          );
        }
    });
  } finally {
    await db.end();
  }
}
if (require.main === module) setup().catch(fail);
module.exports = { admin, visitor };
