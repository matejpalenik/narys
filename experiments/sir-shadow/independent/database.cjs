'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { randomBytes, generateKeyPairSync, sign, verify } = require('node:crypto');
const { createRequire } = require('node:module');
const { Client } = createRequire(path.resolve('apps/narys/package.json'))('pg');
const token = () => randomBytes(32).toString('hex');
const read = (f) => fs.readFileSync(f, 'utf8').trim();
function config(dir, space) {
  if (space !== undefined) {
    assert.match(space, /^w[0-9]+$/);
    return JSON.parse(read(path.join(dir, space + '.json')));
  }
  return {
    host: '127.0.0.1',
    port: Number(read(path.join(dir, 'pg/port'))),
    user: 'trial',
    password: read(path.join(dir, 'pg/pass')),
    database: 'postgres',
  };
}
async function connect(settings) {
  const db = new Client({ ...settings, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await db.connect();
  return db;
}
async function transaction(db, fn) {
  await db.query('begin');
  try {
    const x = await fn();
    await db.query('commit');
    return x;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
async function empty(db) {
  const { rows } = await db.query(
    "select table_schema,table_name from information_schema.tables where table_schema not in ('pg_catalog','information_schema','compact')",
  );
  assert.deepEqual(rows, []);
}
async function initialize(dir) {
  const db = await connect(config(dir));
  try {
    await empty(db);
    const { pins } = require('./worker.cjs');
    const pair = generateKeyPairSync('ed25519');
    const save = (file, v) =>
      fs.writeFileSync(path.join(dir, file), v, { flag: 'wx', mode: 0o600 });
    save('issuer.pem', pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    save('verify.pem', pair.publicKey.export({ type: 'spki', format: 'pem' }));
    await transaction(db, async () => {
      await db.query(read(path.join(__dirname, 'schema.sql')));
      for (const i of pins.keys()) {
        const space = 'w' + i,
          settings = { ...config(dir), user: 'visitor_' + i, password: token() };
        await db.query(
          'create role ' +
            settings.user +
            " login in role browsers password '" +
            settings.password +
            "'",
        );
        await db.query('insert into compact.permit(space,principal) values($1,$2)', [
          space,
          settings.user,
        ]);
        await db.query('insert into compact.head(space) values($1)', [space]);
        save(space + '.json', JSON.stringify(settings));
      }
    });
    const settings = await db.query(
      "select version(),current_setting('fsync') as fsync,current_setting('synchronous_commit') as synchronous_commit,current_setting('full_page_writes') as full_page_writes",
    );
    console.log(JSON.stringify(settings.rows[0]));
  } finally {
    await db.end();
  }
}
function seal(dir, info) {
  const body = JSON.stringify(info);
  return { body, signature: sign(null, Buffer.from(body), read(path.join(dir, 'issuer.pem'))) };
}
function decode(key, row) {
  assert(verify(null, Buffer.from(row.body), key, row.signature), 'untrusted pin');
  const p = JSON.parse(row.body);
  for (const k of ['space', 'snapshot', 'revision', 'n', 'parent'])
    assert.equal(p[k], row[k], k + ' mismatch');
  return p;
}
module.exports = { config, connect, transaction, empty, seal, decode };
if (require.main === module)
  initialize(process.argv[2]).catch((e) => {
    console.error(e.code ?? e.message);
    process.exitCode = 1;
  });
