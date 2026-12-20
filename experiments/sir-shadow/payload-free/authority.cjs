'use strict';
const { app, assert, connect, shared, SirDraftSchema } = require('../publication/common.cjs');
const { ready, failed } = require('../independent/store.cjs');
const { PostgresSirSealVerification: Seal } = shared('postgres-sir-seal-verification');
const { PostgresStructureReads } = app(
  './src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads.ts',
);

// The old role contract positively requires the production payload tables.
// Enforce a separate read contract with an exact relation allowlist.
const allowed = [
  'public.account',
  'public.architecture_workspace',
  'public.session',
  'public.workspace_grant',
  'public.repository_access_verification',
  'public.sir_workspace_head',
  'public.sir_snapshot',
  'public.sir_snapshot_verification',
  'public.sir_snapshot_payload_version',
  'public.sir_scene_request',
  'native.status',
];
async function requireRestricted(pool) {
  const {
    rows: [r],
  } = await pool.query(
    `
  select current_user=session_user and not exists(
    select 1 from pg_roles where (rolname=current_user or pg_has_role(oid,'member'))
    and (rolname<>current_user or rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
  ) and not has_database_privilege(current_database(),'CREATE')
  and not has_parameter_privilege('session_replication_role','SET')
  and not exists(select 1 from pg_namespace where nspname in ('public','native') and has_schema_privilege(oid,'CREATE'))
  and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','native') and p.proowner=current_user::regrole)
  and not exists(
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','native') and c.relkind in ('r','v','p','m','f') and (
      c.relowner=current_user::regrole or has_table_privilege(c.oid,'UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
      or has_any_column_privilege(c.oid,'UPDATE,REFERENCES')
      or (c.oid<>'public.sir_scene_request'::regclass and has_any_column_privilege(c.oid,'INSERT'))
      or (not ((n.nspname||'.'||c.relname)=any($1)) and has_any_column_privilege(c.oid,'SELECT'))
    )
  ) and has_table_privilege('public.sir_scene_request','INSERT')
  and (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where (n.nspname||'.'||c.relname)=any($1) and has_any_column_privilege(c.oid,'SELECT'))=$2
  and exists(select from pg_constraint where conrelid='public.sir_snapshot'::regclass
    and confrelid='native.origin_key'::regclass and convalidated and contype='f') as ok`,
    [allowed, allowed.length],
  );
  assert.equal(r.ok, true, 'invalid authority-only profile');
}
async function open() {
  const connection = connect('reader'),
    db = connection.db,
    pool = db.$client;
  try {
    await requireRestricted(pool);
    const production = new PostgresStructureReads(db, new SirDraftSchema());
    const store = {
      activeSnapshotId: production.activeSnapshotId.bind(production),
      issuedRequest: production.issuedRequest.bind(production),
      rememberIssued: production.rememberIssued.bind(production),
      async resolveCompact(compact, workspace, snapshot, c) {
        const base = await compact.resolve(workspace, snapshot, c);
        if (base.kind !== 'ready') return failed();
        c.charge('statements', 1);
        const seal = await Seal.current(db, workspace, snapshot);
        if (!seal) return failed();
        c.charge('rows', 1);
        c.charge('bytes', Buffer.byteLength(JSON.stringify(seal)));
        const { snapshot: header, origins } = base.value;
        if (
          seal.schemaVersion !== '0.1.0-draft.4' ||
          header.schemaVersion !== seal.schemaVersion ||
          header.snapshotId !== seal.snapshotId ||
          header.sourceRevisionId !== seal.sourceRevisionId ||
          origins.length !== 1 ||
          origins[0].kind !== 'SourceRevision' ||
          origins[0].id !== seal.sourceRevisionId
        )
          return failed();
        return ready({ seal, origins, snapshot: header });
      },
    };
    async function initialStatus(workspace, repository) {
      const {
        rows: [row],
      } = await pool.query(
        `select case when j.state='complete' and j.eligibility='withheld'
      then 'failed' else j.state end as state from architecture_workspace w
      left join native.status j on j.workspace_id=w.id and j.revision_identifier=w.initial_revision
      where w.id=$1 and w.repository_id=$2 and w.selected_path='.'`,
        [workspace, repository],
      );
      return !row || row.state === 'complete' ? undefined : (row.state ?? 'queued');
    }
    return { connection, pool, store, initialStatus };
  } catch (e) {
    await connection.close();
    throw e;
  }
}
module.exports = { open, requireRestricted };
