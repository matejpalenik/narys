'use strict';
const assert = require('node:assert/strict');
const { execute, budget } = require('../qualification/reference/requests.cjs');
const { oracle } = require('../replica/oracle.cjs');

// Only the generated trials use this adapter. Faults affect a request's
// private positions after PostgreSQL returns. The primary is never replaced.
function inject(sql) {
  let fault;
  return {
    takePositions: sql.takePositions,
    set(value) {
      fault = value;
    },
    bind(...args) {
      const bound = sql.bind(...args);
      if (!fault) return bound;
      return {
        ...bound,
        async points(ids) {
          const rows = await bound.points(ids);
          assert.equal(rows.length, 1);
          if (fault === 'omit') return [];
          const [other] = await bound.points([fault]);
          assert.notEqual(rows[0].position, other.position);
          return [{ ...rows[0], position: other.position }];
        },
      };
    },
  };
}

async function controls({ primary, source, cache, catalog, shared, access, probe }) {
  const canonical = oracle(primary, source);
  const { identity } = catalog;
  const { snapshotId } = identity;
  const modules = { snapshotId, kind: 'page', scope: { kind: 'modules' }, limit: 2 };
  const run = (q) => async (reader, c) => (await execute(reader, c, q)).res;
  const page = await canonical(budget({}), run(modules));
  const entry = page.value.entries[0];
  const point = { snapshotId, kind: 'record', ids: [entry.locations[0].id] };
  const record = await canonical(budget({}), run(point));
  assert.equal(record.value.length, 1);
  const never = () => assert.fail('forbidden read');
  const query = async (replica, q, result, read = run(q)) => {
    const r = await replica.compare(replica.identity, () => result, read, {
      query: q,
      hints: true,
    });
    assert.equal(r.result, result);
    return r.status;
  };
  const bare = (replica) => query(replica, point, record);
  const checks = [];
  for (const reader of [catalog, shared]) {
    await assert.rejects(
      reader.compare({ ...reader.identity, workspaceId: 'other' }, never, never),
      /wrong scope/,
    );
    await assert.rejects(
      reader.compare({ ...reader.identity, revision: 'other' }, never, never),
      /wrong scope/,
    );
    assert.equal(
      await query(reader, point, { kind: 'failed', reason: 'invalid-selection' }, never),
      'primary-only',
    );
    assert.equal(
      await query(reader, point, record, (_r, b) => b.charge('items', b.remaining('items') + 1)),
      'budget',
    );
  }
  checks.push('foreign-workspace', 'foreign-revision', 'primary-refusal', 'item-budget');
  cache.clear(identity);
  await assert.rejects(
    query(catalog, modules, page, async (r, b) => {
      const response = await run(modules)(r, b);
      access.granted = false;
      return response;
    }),
    /access unavailable/,
  );
  await assert.rejects(catalog.compare(identity, never, never), /access unavailable/);
  access.granted = true;
  assert.equal(await bare(catalog), 'fallback');
  assert.equal(await query(catalog, modules, page), 'matched');
  assert.equal(await bare(catalog), 'matched');
  checks.push('revoked-before-return', 'revoked-before-read', 'no-revoked-hints', 'matched-hint');
  assert.equal(await query(catalog, point, record, async () => page), 'diverged');
  assert.equal(await query(catalog, point, record, never), 'quarantined');
  checks.push('divergence', 'no-retry-after-divergence');
  probe.set('omit');
  assert.equal(await bare(shared), 'fallback');
  probe.set(undefined);
  assert.equal(await bare(shared), 'matched');
  probe.set(entry.recordId);
  assert.equal(await bare(shared), 'unavailable');
  assert.equal(await query(shared, point, record, never), 'quarantined');
  checks.push('missing-position', 'retry-after-miss', 'wrong-position', 'position-quarantine');
  return checks;
}
module.exports = { inject, controls };
