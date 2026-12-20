'use strict';
// A separate application composition. Reuse the canonical runner, admission
// and lease protocol. Only the snapshot port and storage authority change.
const path = require('node:path');
const { app, assert, dir, hash, fs, fail } = require('../publication/common.cjs');
const { sql } = app('drizzle-orm');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { key } = require('../independent/publication.cjs');
const { decode } = require('../native-worker/receipt.cjs');
const { open, profile } = require('./reader.cjs');
const signing = (name) => fs.readFileSync(path.join(dir, '../signer', name));
function writer() {
  const url = new URL(signing('publisher').toString('utf8'));
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, process.env.PGPORT);
  assert.match(url.pathname, /^\/narys_test_[0-9a-f]{32}$/);
  assert.match(url.username, /^narys_publisher_[a-f0-9]{32}$/);
  assert.equal(url.pathname, new URL(fs.readFileSync(dir + '/reader', 'utf8')).pathname);
  return PostgresDatabase.open(url.href);
}
async function lock(tx, p) {
  const result = await tx.execute(sql`select binding from native.base where space=${p.space}
   and snapshot=${p.base} and valid for share`);
  assert(result.rowCount === 1 && result.rows[0].binding === p.binding, 'unavailable signed base');
}
async function seal(tx, p, mode, admitted) {
  const { snapshot, origin, workspace, space, base, revision } = p;
  const candidate = admitted.serialize();
  assert.equal(candidate.snapshotId, snapshot);
  assert.equal(candidate.sourceRevisionId, origin.id);
  assert.equal(candidate.analysisMode, 'repository-static');
  assert.equal(candidate.schemaVersion, '0.1.0-draft.4');
  assert.equal(origin.revisionIdentifier, revision);
  assert(p.delta.readable, 'unsupported contribution');
  await lock(tx, p);
  const snapshotKey = (await tx.execute(sql`select nextval('native.snapshot_keys')::text as k`))
    .rows[0].k;
  const stamp = {
    workspaceId: workspace,
    snapshotKey,
    snapshotId: snapshot,
    sourceRevisionId: origin.id,
    schemaVersion: candidate.schemaVersion,
    payloadVersion: '1',
    verifierVersion: 'compact-admitted/1',
    headerDigest: hash(JSON.stringify([mode, snapshotKey, p])),
  };
  const inserted = await tx.execute(sql`insert into native.sir_snapshot
 (snapshot_pk,workspace_id,snapshot_id,revision_identifier,source_revision_id,space,base,seal,state)
 select ${snapshotKey}::bigint,r.workspace_id,${snapshot},r.revision_identifier,${origin.id},
 ${space},${base},${JSON.stringify(stamp)}::jsonb,'sealed'
 from native.sir_revision r where r.workspace_id=${workspace} and r.revision_identifier=${revision}
 and r.repository_identifier=${origin.repositoryIdentifier} returning seal`);
  assert.equal(inserted.rowCount, 1);
  assert.deepEqual(inserted.rows[0].seal, stamp);
  return stamp;
}
async function activate(target, snapshot, tx) {
  const rows = await tx.execute(sql`select d.* from native.delivery d
 join native.sir_snapshot s on (s.workspace_id,s.snapshot_id)=(d.workspace,d.snapshot)
 where d.workspace=${target.workspaceId} and d.snapshot=${snapshot} and s.state='sealed'`);
  assert.equal(rows.rowCount, 1);
  const [row] = rows.rows;
  const p = decode(key(dir), row, row.space, target.workspaceId, snapshot);
  assert.equal(p.revision, target.origin.revision);
  assert.equal(p.origin.repositoryIdentifier, target.origin.repository);
  await lock(tx, p);
  const r =
    await tx.execute(sql`update native.sir_workspace_head h set active_snapshot_pk=s.snapshot_pk,activated_generation=h.target_generation
 from native.sir_snapshot s where s.workspace_id=h.workspace_id and h.workspace_id=${target.workspaceId}
 and h.target_generation=${target.generation} and h.desired_revision_identifier=${p.revision}
 and s.snapshot_id=${snapshot} and s.seal=${JSON.stringify(p.target.seal)}::jsonb
 and (h.activated_generation<>h.target_generation or h.active_snapshot_pk=s.snapshot_pk)`);
  assert.equal(r.rowCount, 1, 'stale publication target');
}
async function finish(tx, p, target, progress) {
  await progress();
  if (p.mode === 'publish') {
    assert.equal(p.generation, target.generation);
    await activate(target, p.snapshot, tx);
  }
  await progress();
}
async function run() {
  const { publisher } = require('../native-worker/publish.cjs');
  const { execute } = require('../integration/jobs.cjs');

  assert.equal(process.env.NARYS_SHADOW_INDEPENDENT_WRITER, '1');
  const db = writer();
  try {
    await profile(db.db.$client, 'publisher');
  } finally {
    await db.close();
  }
  const issuer = signing('issuer.pem');
  await execute((context) => publisher(context, { issuer, seal, finish, activate }), {
    writer,
    open,
  });
}
if (require.main === module)
  run().catch((e) => {
    fail(e);
    console.error(
      String(e.cause?.message ?? e.message)
        .split('\n')[0]
        .slice(0, 128),
    );
  });
module.exports = { writer, activate, seal, finish, signing };
