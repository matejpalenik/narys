'use strict';
const { assert, dir, connect } = require('../publication/common.cjs');
const { ready, failed } = require('../independent/store.cjs');
const { key } = require('../independent/publication.cjs');
const { delivery } = require('../native-worker/reader.cjs');
async function profile(pool, role) {
  const {
    rows: [r],
  } = await pool.query(`select current_user=session_user
 and not exists(select from pg_roles where rolname=current_user and (rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication))
 and not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and left(c.relname,4)='sir_' and c.relkind in ('r','p','m','v','f') and
  (has_any_column_privilege(c.oid,'select,insert,update,references') or has_table_privilege(c.oid,'truncate,delete,trigger')))
 and not has_schema_privilege('native','create')
 and not has_schema_privilege('public','create')
 and to_regclass('sir_snapshot')='native.sir_snapshot'::regclass
 and to_regclass('sir_worker_job')='native.sir_worker_job'::regclass
 and has_table_privilege('native.sir_snapshot','select')
 and not has_table_privilege('native.sir_snapshot','update,delete,truncate')
 and not has_column_privilege('native.base','valid','update') as safe,
 has_table_privilege('native.delivery','insert') as publisher,
 has_table_privilege('native.sir_worker_job','select') as jobs,
 has_table_privilege('native.sir_scene_request','insert') as scenes`);
  assert.deepEqual(r, {
    safe: true,
    publisher: role === 'publisher',
    jobs: role === 'publisher',
    scenes: role === 'reader',
  });
}
async function current(db, workspace, snapshot) {
  const {
    rows: [r],
  } = await db.$client.query(
    `select s.seal from native.sir_snapshot s
 join native.base b on (s.space,s.base)=(b.space,b.snapshot) and b.valid
 where s.workspace_id=$1 and s.snapshot_id=$2 and s.state='sealed'`,
    [workspace, snapshot],
  );
  return r?.seal;
}
async function open(id) {
  const connection = connect('reader'),
    db = connection.db,
    pool = db.$client;
  async function one(c, text, values) {
    c.charge('statements', 1);
    const {
      rows: [row],
    } = await pool.query(text, values);
    if (row) {
      c.charge('rows', 1);
      c.charge('bytes', Buffer.byteLength(JSON.stringify(row)));
    }
    return row;
  }
  try {
    await profile(pool, 'reader');
    const store = {
      resolveSeal: current,
      async resolveCompact(compact, workspace, snapshot, c) {
        const base = await compact.resolve(workspace, snapshot, c);
        if (base.kind !== 'ready') return failed();
        c.charge('statements', 1);
        const seal = await current(db, workspace, snapshot);
        if (!seal) return failed();
        c.charge('rows', 1);
        c.charge('bytes', Buffer.byteLength(JSON.stringify(seal)));
        const { snapshot: header, origins } = base.value;
        if (
          seal.verifierVersion !== 'compact-base/1' ||
          seal.headerDigest !== base.value.seal.headerDigest ||
          header.snapshotId !== seal.snapshotId ||
          header.sourceRevisionId !== seal.sourceRevisionId ||
          header.schemaVersion !== seal.schemaVersion ||
          origins.length !== 1 ||
          origins[0].id !== seal.sourceRevisionId
        )
          return failed();
        return ready({ seal, snapshot: header, origins });
      },
      // Post-commit observation by the job harness only.
      async resolve(workspace, snapshot, c) {
        assert(id !== undefined);
        const visitor = await delivery(key(dir), 'w' + id, workspace, current);
        try {
          return await visitor.resolve(snapshot, c);
        } finally {
          await visitor.close();
        }
      },
      async activeSnapshotId(workspace, c) {
        const row = await one(
          c,
          `select s.snapshot_id from native.sir_workspace_head h join native.sir_snapshot s
      on (h.workspace_id,h.active_snapshot_pk)=(s.workspace_id,s.snapshot_pk)
      join native.base b on (s.space,s.base)=(b.space,b.snapshot) and b.valid
      where h.workspace_id=$1 and s.state='sealed'`,
          [workspace],
        );
        return row ? ready(row.snapshot_id) : failed();
      },
      async rememberIssued(target, scene, c) {
        const request = JSON.stringify(scene.request);
        c.charge('bytes', Buffer.byteLength(request));
        c.charge('statements', 1);
        const result = await pool.query(
          `insert into native.sir_scene_request(snapshot_pk,scene_id,request_json)
      select s.snapshot_pk,$2,$3 from native.sir_snapshot s join native.base b on (s.space,s.base)=(b.space,b.snapshot) and b.valid
      where s.snapshot_pk=$1 and s.seal=$4::jsonb on conflict do nothing`,
          [target.seal.snapshotKey, scene.sceneId, request, target.seal],
        );
        if (result.rowCount === 1) return ready();
        const found = await one(
          c,
          `select 1 from native.sir_scene_request where snapshot_pk=$1 and scene_id=$2 and request_json::jsonb=$3::jsonb`,
          [target.seal.snapshotKey, scene.sceneId, request],
        );
        return found ? ready() : failed();
      },
      async issuedRequest(workspace, snapshot, scene, c) {
        const row = await one(
          c,
          `select r.request_json from native.sir_scene_request r join native.sir_snapshot s using(snapshot_pk)
     where s.workspace_id=$1 and s.snapshot_id=$2 and r.scene_id=$3`,
          [workspace, snapshot, scene],
        );
        return row ? ready(row.request_json) : failed();
      },
    };
    async function initialStatus(workspace, repository) {
      const {
        rows: [r],
      } = await pool.query(
        `select case when j.state='complete' and j.eligibility='withheld'
      then 'failed' else j.state end as state from architecture_workspace w
      left join native.status j on j.workspace_id=w.id and j.revision_identifier=w.initial_revision
      where w.id=$1 and w.repository_id=$2 and w.selected_path='.'`,
        [workspace, repository],
      );
      return !r || r.state === 'complete' ? undefined : (r.state ?? 'queued');
    }
    return { connection, pool, store, initialStatus };
  } catch (e) {
    await connection.close();
    throw e;
  }
}
module.exports = { open, profile, current };
