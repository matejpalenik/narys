'use strict';
const { app, assert, dir, write, fail } = require('../publication/common.cjs');
const { connect, config } = require('../independent/database.cjs');
const { PostgresTestDatabase } = app('./tests/support/postgres-test-database.ts');
async function initialize() {
  const pg = config(dir);
  const admin = await connect(pg);
  try {
    await admin.query('create database narys_test template template0');
  } finally {
    await admin.end();
  }
  const url = new URL('postgresql://127.0.0.1/narys_test');
  url.port = String(pg.port);
  url.username = pg.user;
  url.password = pg.password;
  process.env.NARYS_TEST_DATABASE_URL = url.href;
  const db = await PostgresTestDatabase.create();
  try {
    const info = (
      await db.db.$client.query(
        `select extversion vector,current_setting('fsync') fsync,current_setting('full_page_writes') pages,current_setting('synchronous_commit') sync from pg_extension where extname='vector'`,
      )
    ).rows[0];
    assert([info.fsync, info.pages, info.sync].every((x) => x === 'on'));
    write('writer', await db.scopedWriterConnection());
    write('reader', await db.scopedReaderConnection());
    console.log(JSON.stringify(info));
  } catch (e) {
    await db.close();
    throw e;
  }
}
// Drop setup connections. Keep this disposable database for cold reopens.
initialize().then(
  () => process.exit(0),
  (e) => {
    fail(e);
    process.exit(1);
  },
);
