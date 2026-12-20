'use strict';
// Same physical cluster and build. Include allocated pages, TOAST and
// indexes once per relation. Report reusable application metadata apart.
const { assert, fail, log, fs, hash } = require('../publication/common.cjs');
const { relative } = require('node:path');
const { connect } = require('../independent/database.cjs');
const { root, settings } = require('./isolation.cjs');
function directory(folder) {
  const entries = fs.readdirSync(folder, { withFileTypes: true, recursive: true });
  const inventory = [];
  let bytes = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    assert(entry.isFile());
    const name = entry.parentPath + '/' + entry.name;
    const contents = fs.readFileSync(name);
    bytes += contents.length;
    inventory.push(JSON.stringify([relative(folder, name), contents.length, hash(contents)]));
  }
  return { files: inventory.length, bytes, digest: hash(JSON.stringify(inventory.sort())) };
}
async function inspect(cfg, arm) {
  const db = await connect(cfg);
  try {
    const schema = arm === 'primary' ? 'public' : 'native';
    const rows = (
      await db.query(
        `select n.nspname as ns,c.relname as name,pg_total_relation_size(c.oid)::float8 as bytes,
  pg_indexes_size(c.oid)::float8 as indexes from pg_class c join pg_namespace n on c.relnamespace=n.oid
  where c.relkind in ('r','m','S') and
  (case when $1='public' then n.nspname='public' and left(c.relname,4)='sir_' else n.nspname in ('native','compact') end)
  order by 1,2`,
        [schema],
      )
    ).rows;
    const allocations = {};
    let bytes = 0,
      indexes = 0;
    for (const { ns, name, bytes: size, indexes: idx } of rows) {
      const group =
        ns === 'compact'
          ? 'bases'
          : name === 'sir_scene_request'
            ? 'scenes'
            : ['sir_completed_revision', 'sir_worker_job'].includes(name)
              ? 'jobs'
              : 'publication';
      allocations[group] = (allocations[group] ?? 0) + size;
      bytes += size;
      indexes += idx;
    }
    const [usage] = (
      await db.query(`select count(*)::int as jobs,
  sum(octet_length(declarations_json::text))::float8 as declarations,
  sum(octet_length(outcome_json::text))::float8 as outcomes,
  (select count(*)::int from ${schema}.sir_completed_revision) as completed,
  (select count(*)::int from ${schema}.sir_scene_request) as scenes,
  (select count(*)::int from ${schema}.sir_snapshot) as snapshots from ${schema}.sir_worker_job`)
    ).rows;
    const artifacts = directory(root + '/' + arm + '/artifacts');
    const encoded =
      arm === 'shadow'
        ? (
            await db.query(
              'select sum(octet_length(body)+octet_length(signature))::float8 as bytes from native.delivery',
            )
          ).rows[0].bytes
        : undefined;
    return { allocations, bytes, indexes, usage, artifacts, encoded };
  } finally {
    await db.end();
  }
}
async function measure() {
  const cfg = settings();
  const primary = await inspect(cfg.primary, 'primary'),
    shadow = await inspect(cfg.shadow, 'shadow');
  assert.deepEqual(primary.artifacts, shadow.artifacts);
  return { primary, shadow };
}
measure().then(log).catch(fail);
