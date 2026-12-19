'use strict';
const { app, assert, shared, workspace, budget } = require('./common.cjs');
const { PostgresDatabase } = app(
  '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres',
);
const { PostgresSirSealVerification: Seal } = shared('postgres-sir-seal-verification');
const { boundaryKinds } = app('@narys/projection/structural-projection-read');
const { sql } = app('drizzle-orm');

function points(key, ids) {
  assert(ids.length > 0 && ids.length <= 128);
  return sql`SELECT record_id AS id,directory_position AS position FROM sir_record
   WHERE snapshot_pk=${key} AND record_id=ANY(${sql.param(ids)}::text[])`;
}
function page(key, { kinds, after, limit }) {
  const unique = [...new Set(kinds)].sort();
  assert(unique.length && unique.every((k) => k === 'SourceModule' || boundaryKinds.includes(k)));
  assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 25);
  const cursor = after === undefined ? sql.empty() : sql` AND record_id>${after}`;
  const parts = unique.map(
    (k) => sql`(SELECT record_id AS id,directory_position AS position FROM sir_record
   WHERE snapshot_pk=${key} AND kind=${k}${cursor} ORDER BY record_id LIMIT ${limit})`,
  );
  return sql`SELECT * FROM (${sql.join(parts, sql` UNION ALL `)}) AS page ORDER BY id LIMIT ${limit}`;
}

// Lookup runs in a read-only transaction. Check the entire current seal in
// that same view before issuing either query against the real primary index.
async function scoped(db, seal, control, run) {
  assert.equal(seal.workspaceId, workspace);
  control.charge('statements', 1);
  return PostgresDatabase.boundedTransaction(
    db,
    control,
    async (tx) => {
      control.charge('statements', 1);
      const current = await Seal.current(tx, workspace, seal.snapshotId);
      control.charge('rows', 1);
      control.charge('bytes', Buffer.byteLength(JSON.stringify(current ?? null)));
      assert.deepEqual(current, seal, 'stale position authority');
      return run(tx);
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

function primary(db, seal, offsets, authorized) {
  let fault;
  return {
    takePositions() {
      const p = offsets;
      assert(p);
      offsets = undefined;
      return p;
    },
    inject(value) {
      fault = value;
    },
    bind(identity, control, usage) {
      assert.equal(identity.workspaceId, workspace);
      assert.equal(identity.snapshotId, seal.snapshotId);
      assert.equal(identity.sourceRevisionId, seal.sourceRevisionId);
      const key = seal.snapshotKey;
      async function read(statement, max) {
        assert(authorized(identity));
        return scoped(db, seal, control, async (tx) => {
          assert(authorized(identity));
          control.charge('statements', 1);
          usage.sql++;
          const { rows } = await tx.execute(statement);
          assert(rows.length <= max);
          const bytes = Buffer.byteLength(JSON.stringify(rows));
          control.charge('rows', rows.length);
          control.charge('bytes', bytes);
          usage.rows += rows.length;
          usage.sqlBytes += bytes;
          return rows;
        });
      }
      return {
        async points(ids) {
          if (!ids.length) return [];
          const rows = await read(points(key, ids), ids.length);
          if (fault === 'missing') return [];
          if (fault === 'swap') {
            assert.equal(rows.length, 2);
            return rows.map((r, i) => ({ ...r, position: rows[1 - i].position }));
          }
          return rows;
        },
        page: (q) => (q.kinds.length ? read(page(key, q), q.limit) : []),
      };
    },
  };
}

// Only retain operator names, row counts and buffer counters. No literals or IDs.
async function plans(db, seal, ids) {
  const key = seal.snapshotKey;
  return scoped(db, seal, budget({}), async (tx) => {
    const probes = { point: points(key, [ids[0]]), batch: points(key, ids.slice(0, 128)) };
    for (const [name, after] of [
      ['first', undefined],
      ['middle', ids[Math.floor(ids.length / 2)]],
      ['last', ids.at(-2)],
    ]) {
      probes[name] = page(key, { kinds: ['SourceModule'], limit: 10, after });
    }
    const results = {};
    for (const [label, statement] of Object.entries(probes)) {
      const { rows } = await tx.execute(sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${statement}`);
      const root = rows[0]['QUERY PLAN'][0].Plan;
      const scans = [];
      function visit(op) {
        if (op['Relation Name'] === 'sir_record' || op['Index Name']) {
          scans.push({
            type: op['Node Type'],
            index: op['Index Name'],
            rows: op['Actual Rows'],
            removed: op['Rows Removed by Filter'] ?? 0,
            loops: op['Actual Loops'],
          });
        }
        for (const child of op.Plans ?? []) visit(child);
      }
      visit(root);
      assert(scans.length > 0);
      results[label] = {
        scans,
        returned: root['Actual Rows'],
        buffers: root['Shared Hit Blocks'] + root['Shared Read Blocks'],
      };
    }
    return results;
  });
}
module.exports = { primary, plans, scoped };
