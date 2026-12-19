'use strict';
const { app, log, workspace, assert, write, select, fail } = require('./common.cjs');
const { PostgresTestDatabase } = app('./tests/support/postgres-test-database.ts');
async function setup() {
  const db = await PostgresTestDatabase.create();
  try {
    const { origin } = select(0).data;
    const [owner, name] = origin.repository.split('/');
    await db.db.$client.query(
      `INSERT INTO architecture_workspace
   (id,repository_id,repository_owner,repository_name,repository_url,selected_path,tracked_branch,initial_revision,configured_by,created_at)
   VALUES ($1,$2,$3,$4,$5,'.','main',$6,'owner',1)`,
      [
        workspace,
        origin.repository,
        owner,
        name,
        'https://github.com/' + origin.repository,
        origin.revision,
      ],
    );
    const {
      rows: [info],
    } = await db.db.$client
      .query(`SELECT current_setting('server_version') version,extversion vector,
    current_setting('fsync') fsync,current_setting('synchronous_commit') sync,
    current_setting('full_page_writes') pages,current_setting('shared_buffers') buffers
    FROM pg_extension WHERE extname='vector'`);
    assert.match(info.version, /^19\./);
    assert.equal(info.vector, '0.8.7');
    assert([info.fsync, info.sync, info.pages].every((s) => s === 'on'));
    write('writer', await db.scopedWriterConnection());
    write('reader', await db.scopedReaderConnection());
    log({ stage: 'cluster', ...info });
  } catch (e) {
    await db.close();
    throw e;
  }
}
// This private cluster persists between the writer and read-only replays.
// Terminate the two fixture setup connections without dropping its database.
setup().then(
  () => process.exit(0),
  (e) => {
    fail(e);
    process.exit(1);
  },
);
