'use strict';
const {
  app,
  worker,
  assert,
  fs,
  hash,
  log,
} = require('../qualification/reference/baseline/env.cjs');
const { sample } = require('../replica/input.cjs');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { SirDraftSchema } = worker(
  '@narys/semantic-model/infrastructure/serialization/sir-draft-schema',
);
const { PostgresStructureReads } = app(
  './src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads.ts',
);
const { budget } = require('../qualification/reference/requests.cjs');
const { OUTPUT: dir, PROFILE: profile } = process.env;
const workspace = 'isolated-experiment';
const shared = (file) =>
  app('@narys/shared/workspace-publication/infrastructure/persistence/' + file);
const time = () => performance.now();
const privateFile = (name) => dir + '/' + name;
function write(name, bytes) {
  fs.writeFileSync(privateFile(name), bytes, { mode: 0o600, flag: 'wx' });
}
function select(i) {
  if (profile === 'check') {
    assert(i >= 0 && i < 3);
    return { data: sample(i) };
  }
  assert.equal(profile, 'history');
  const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
  const row = JSON.parse(
    fs
      .readFileSync(process.env.E + '/previous-full.jsonl', 'utf8')
      .trim()
      .split('\n')[i],
  );
  assert.equal(row.revision, revisions[i]);
  return { data: input(row.revision), prior: { id: row.assembly.id, snapshotId: row.snapshotId } };
}
function connect(role) {
  const u = new URL(fs.readFileSync(privateFile(role), 'utf8'));
  assert.equal(u.hostname, '127.0.0.1');
  assert.equal(u.port, process.env.PGPORT);
  assert.equal(u.search, '');
  assert.match(u.pathname, /^\/narys_test_[0-9a-f]{32}$/);
  assert.match(u.username, new RegExp('^narys_' + role + '_[0-9a-f]{32}$'));
  return PostgresDatabase.open(u.toString());
}
async function web() {
  const connection = connect('reader');
  try {
    const store = new PostgresStructureReads(connection.db, new SirDraftSchema());
    await store.requireReadPrivileges();
    return { store, connection, pool: connection.db.$client };
  } catch (e) {
    await connection.close();
    throw e;
  }
}
async function size(pool) {
  return (
    await pool.query(`SELECT sum(pg_total_relation_size(relid))::float8 bytes,
  sum(pg_indexes_size(relid))::float8 indexes,
  pg_total_relation_size('sir_record')::float8 records,
  pg_indexes_size('sir_record')::float8 recordIndexes,pg_current_wal_insert_lsn() lsn
  FROM pg_stat_user_tables WHERE left(relname,4)='sir_'`)
  ).rows[0];
}
async function delta(pool, start) {
  const { lsn, ...end } = await size(pool);
  const { wal } = (await pool.query('SELECT pg_wal_lsn_diff($1,$2)::float8 wal', [lsn, start.lsn]))
    .rows[0];
  return { ...end, added: end.bytes - start.bytes, wal };
}
function fail(e) {
  // A database error may contain a data row or the connection string.
  console.error(
    e.name,
    e.code ?? e.reason ?? '',
    e.cause?.code ?? '',
    e.stack
      ?.split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 7),
  );
  process.exitCode = 1;
}
module.exports = {
  app,
  worker,
  assert,
  fs,
  hash,
  log,
  dir,
  workspace,
  profile,
  shared,
  time,
  privateFile,
  write,
  select,
  connect,
  web,
  size,
  delta,
  fail,
  budget,
  SirDraftSchema,
};
