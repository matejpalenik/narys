'use strict';
// A single private PostgreSQL connection owns one temporary projection of
// sir_record. It has no application credentials, payloads, grants or heads.
const path = require('node:path');
const { app, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { PostgresSirDirectory } = require(
  path.resolve(
    'packages/shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-directory.ts',
  ),
);
const { Client } = app('pg');
const { boundaryKinds } = app('@narys/projection/structural-projection-read');

async function primaryIndex(snapshot, workspaceId) {
  const start = performance.now();
  const { snapshotId } = snapshot;
  const host = process.env.TRIAL_SOCKET;
  assert(
    /^\/(?:private\/)?tmp\/narys-addresses\.[a-zA-Z0-9]+$/.test(host),
    'private socket required',
  );
  const db = new Client({
    host,
    port: 5432,
    user: 'narys_trial',
    database: 'postgres',
    ssl: false,
  });
  await db.connect();
  try {
    const version = (await db.query('SHOW server_version')).rows[0].server_version;
    await db.query(`CREATE TEMP TABLE address_trial(
     snapshot_pk bigint NOT NULL, record_id text COLLATE "C" NOT NULL, kind text NOT NULL,
     directory_position bigint NOT NULL,
     PRIMARY KEY(snapshot_pk,record_id),
     UNIQUE(snapshot_pk,directory_position));
     CREATE INDEX address_trial_kind ON address_trial(snapshot_pk,kind,record_id)`);
    const authority = new PostgresSirDirectory(workspaceId, '1', snapshot);
    let positions = new Float64Array(snapshot.records.length);
    for (let i = 0; i < positions.length; i += 4096) {
      const rows = snapshot.records.slice(i, i + 4096);
      const offsets = rows.map((r, j) => {
        // bind() also accepts a block digest. It does not enter the test table.
        const offset = authority.bind(r, hash(JSON.stringify(r)));
        positions[i + j] = offset;
        return offset;
      });
      const inserted = await db.query(
        `INSERT INTO address_trial
       SELECT 1,* FROM unnest($1::text[],$2::text[],$3::bigint[])`,
        [rows.map((r) => r.id), rows.map((r) => r.kind), offsets],
      );
      assert.equal(inserted.rowCount, rows.length);
    }
    await db.query("ANALYZE address_trial; SET statement_timeout='10s'; BEGIN READ ONLY");
    const bytes = Number(
      (await db.query("SELECT pg_total_relation_size('pg_temp.address_trial') AS bytes")).rows[0]
        .bytes,
    );
    const metrics = { version, bytes, rows: positions.length, setupMs: performance.now() - start };
    function bind(identity, control, usage) {
      assert.equal(identity.workspaceId, workspaceId);
      assert.equal(identity.snapshotId, snapshotId);
      async function read(sql, params, max) {
        control.charge('statements', 1);
        usage.sql++;
        const rows = (await db.query(sql, params)).rows;
        assert(rows.length <= max);
        control.charge('rows', rows.length);
        const logicalBytes = Buffer.byteLength(JSON.stringify(rows));
        control.charge('bytes', logicalBytes);
        usage.sqlBytes += logicalBytes;
        usage.rows += rows.length;
        return rows;
      }
      return {
        async points(ids) {
          if (!ids.length) return [];
          assert(ids.length <= 128);
          return read(
            'SELECT record_id AS id,directory_position AS position FROM pg_temp.address_trial WHERE snapshot_pk=1 AND record_id=ANY($1::text[])',
            [ids],
            ids.length,
          );
        },
        async page({ kinds, after = '', limit }) {
          const unique = [...new Set(kinds)];
          assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 25);
          if (!unique.length) return [];
          assert(unique.every((k) => k === 'SourceModule' || boundaryKinds.includes(k)));
          // Bound each kind separately, exactly like the v1 primary keyset query.
          const queries = unique.map(
            (_, i) =>
              '(SELECT record_id AS id,directory_position AS position FROM pg_temp.address_trial WHERE snapshot_pk=1 AND record_id>$1 AND kind=$' +
              (i + 3) +
              ' ORDER BY record_id LIMIT $2)',
          );
          return read(
            'SELECT * FROM (' + queries.join(' UNION ALL ') + ') results ORDER BY id LIMIT $2',
            [after, limit, ...unique],
            limit,
          );
        },
      };
    }
    return {
      metrics,
      bind,
      takePositions() {
        const p = positions;
        positions = undefined;
        assert(p);
        return p;
      },
      close: () => db.end(),
    };
  } catch (e) {
    await db.end();
    throw e;
  }
}
module.exports = { primaryIndex };
