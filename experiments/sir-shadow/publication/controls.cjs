'use strict';
const { assert, budget, workspace } = require('./common.cjs');
const { scoped } = require('./lookup.cjs');
const { paired } = require('./service.cjs');
const { ProjectionScopeError } = require('../qualification/reference/baseline/env.cjs').app(
  '@narys/projection/engine',
);

// Deliberate faults run only after both passes. A conflicting address poisons
// that binding. No later request may try the shadow on the same binding.
async function controls({
  api,
  replica,
  seal,
  permission,
  lookup,
  expected,
  inspected,
  firstCursor,
  store,
  connection,
  other,
}) {
  const checks = [];
  const never = () => assert.fail('forbidden read');
  const { snapshotId } = seal;
  const page = { snapshotId, kind: 'page', scope: { kind: 'modules' } };
  const assertDenied = async (q, opts) => {
    const answer = await paired(api, replica, q, opts);
    assert.equal(answer.status, 'primary-only');
    assert.equal(answer.result.kind, 'failed');
    assert.equal(answer.stats, undefined);
  };
  await assertDenied(page, { grant: { ...api.access, workspaceId: workspace + '-other' } });
  await assertDenied(page, { grant: { ...api.access, repositoryId: 'different/source' } });
  await assertDenied(page, { expired: true });
  await assertDenied(page, { deny: 1 });
  await assertDenied(page, { deny: 2 });
  await assertDenied(inspected, { deny: 2 });
  checks.push(
    'foreign-workspace',
    'foreign-repository',
    'expired',
    'before-read',
    'after-read',
    'after-inspection',
  );
  const stale = {
    ...inspected,
    input: { ...inspected.input, resultHandle: inspected.input.resultHandle + '!' },
  };
  await assertDenied(stale, {});
  checks.push('invalid-handle');
  if (firstCursor) {
    await assert.rejects(
      api.primary({ ...page, cursor: firstCursor + '!' }, budget({})),
      ProjectionScopeError,
    );
    await assert.rejects(
      api.primary({ ...page, snapshotId: other.seal.snapshotId, cursor: firstCursor }, budget({}), {
        origin: other.origin,
      }),
      ProjectionScopeError,
    );
    checks.push('altered-cursor', 'cross-snapshot-cursor');
  }
  const tampered = { ...seal, payloadVersion: String(Number(seal.payloadVersion) + 1) };
  await assert.rejects(
    scoped(connection.db, tampered, budget({}), never),
    /stale position authority/,
  );
  const resolved = await store.resolve(workspace, snapshotId, budget({}));
  assert.equal(resolved.kind, 'ready');
  const denied = await store.read({ ...resolved.value, seal: tampered }, budget({}), never);
  assert.equal(denied.kind, 'failed');
  checks.push('stale-lookup-seal', 'stale-primary-seal');
  const q = { snapshotId, kind: 'record', ids: expected.modules.slice(0, 2) };
  const primary = await api.primary(q, budget({}));
  assert.equal(primary.kind, 'ready');
  assert.equal(primary.value.length, 2);
  await assert.rejects(
    replica.compare({ ...replica.identity, snapshotId: other.seal.snapshotId }, never, never),
    /wrong scope/,
  );
  await assert.rejects(
    replica.compare(
      replica.identity,
      async () => {
        permission.active = false;
        return primary;
      },
      never,
      { query: q },
    ),
    /access unavailable/,
  );
  permission.active = true;
  await assert.rejects(
    replica.compare(
      replica.identity,
      () => primary,
      async (...args) => {
        const value = await api.observe(q, {})(...args);
        permission.active = false;
        return value;
      },
      { query: q },
    ),
    /access unavailable/,
  );
  permission.active = true;
  checks.push('wrong-binding', 'revoked-before-shadow', 'revoked-after-shadow');
  const single = { ...q, ids: [q.ids[0]] };
  lookup.inject('missing');
  const absent = await paired(api, replica, single);
  assert.equal(absent.status, 'fallback');
  assert.equal(absent.result.value[0].id, single.ids[0]);
  lookup.inject(undefined);
  assert.equal((await paired(api, replica, single)).status, 'matched');
  lookup.inject('swap');
  const wrong = await paired(api, replica, q);
  assert(['unavailable', 'diverged'].includes(wrong.status));
  assert.deepEqual(wrong.result, primary);
  assert.equal(
    (await replica.compare(replica.identity, () => primary, never)).status,
    'quarantined',
  );
  checks.push('missing-position', 'retry', 'swapped-positions', 'quarantine');
  return checks;
}
module.exports = { controls };
