'use strict';
const { assert, budget, fail } = require('../publication/common.cjs');
const { pins } = require('../independent/worker.cjs');
const { reopen } = require('../integration/reopen.cjs');
const { decode } = require('./receipt.cjs');
const { visitor, admin } = require('./database.cjs');

async function recovery(count) {
  assert.equal(process.env.NARYS_SHADOW_NATIVE_WORKER, '1');
  const db = await admin();
  const checks = { verified: 0, revoked: 0 };
  function verify({ authority, record, workspace, space, job, out, target }) {
    const read = (row) => decode(authority, row, space, workspace, job.snapshot);
    const p = read(record);
    assert.deepEqual(p.evidence, out.evidence);
    assert.deepEqual(p.target, target);
    assert.deepEqual(p.delta.ticks, job.lanes);
    assert.deepEqual(p.delta.proof, job.native.retained);
    assert.equal(p.generation, out.extraction.target.publicationGeneration);
    assert.equal(p.mode, job.native.mode);
    assert.equal(p.mode === 'publish' ? 'published' : 'retained', out.extraction.phase);
    const body = Buffer.from(record.body);
    body[0] ^= 1;
    assert.throws(() => read({ ...record, body }), /native signature/);
    assert.throws(() => read({ ...record, base: 'another base' }), { name: 'AssertionError' });
    assert.throws(() => decode(authority, record, space, workspace, record.base), {
      name: 'AssertionError',
    });
    checks.verified++;
    return p;
  }
  async function revoke({ records, reader, workspace, snapshot, before }) {
    // The same space has a second workspace. A permission on one must not
    // reveal the sibling, even to a client that omits its workspace filter.
    const others = await records.query('select 1 from native.delivery where workspace<>$1', [
      workspace,
    ]);
    assert.equal(others.rowCount, 0);
    const set = async (enabled) =>
      assert.equal(
        (
          await db.query('update native.principal set enabled=$1 where workspace=$2', [
            enabled,
            workspace,
          ])
        ).rowCount,
        1,
      );
    await set(false);
    try {
      assert.equal((await records.query('select 1 from native.delivery')).rowCount, 0);
      assert.equal((await reader.resolve(workspace, snapshot, budget({}))).kind, 'failed');
      assert.equal(
        (
          await reader.read(before.value, budget({}), () =>
            assert.fail('native permission revoked'),
          )
        ).kind,
        'failed',
      );
    } finally {
      await set(true);
    }
    assert.deepEqual(await reader.resolve(workspace, snapshot, budget({})), before);
    checks.revoked++;
  }
  async function report() {
    const {
      rows: [size],
    } = await db.query(`select pg_total_relation_size('native.delivery')::float8 as bytes,
   pg_indexes_size('native.delivery')::float8 as indexes,pg_total_relation_size('native.principal')::float8 as grants,
   count(*)::int as publications from native.delivery`);
    return { ...size, ...checks };
  }
  try {
    await reopen(count, { visitor, verify, revoke, report });
  } finally {
    await db.end();
  }
}
if (require.main === module) recovery(Number(process.argv[2] ?? pins.length)).catch(fail);
