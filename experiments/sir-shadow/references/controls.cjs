'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { execute } = require('../qualification/reference/requests.cjs');
const { reader } = require('./reader.cjs');
function change(value) {
  return value.slice(0, -1) + (value.endsWith('A') ? 'B' : 'A');
}

// Use an independent database, with no v1 files. No fault can touch the
// input archive, original directory or any other revision's binding.
async function isolated(options, job) {
  const directory = fs.mkdtempSync(options.directory + '/alone-');
  try {
    fs.cpSync(options.directory + '/v2', directory + '/v2', { recursive: true });
    return await job({ ...options, directory });
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
}

async function controls(options, first, expected, other, cases) {
  const failed = [];
  async function reject(name, job, reason) {
    await assert.rejects(async () => job(), reason, name);
    failed.push(name);
  }
  const { identity, token, signer } = options;
  const receipt = signer.verify(identity, token);
  const names = signer.bind(receipt);
  const [
    {
      entry: { recordId: id },
      reference: ref,
    },
    second,
  ] = first.delivered;
  const cursor = first.first,
    limit = expected.limit;
  const q = { kind: 'record', snapshotId: identity.snapshotId, ids: [id] };
  const point = (api, r = ref, query = q) =>
    api.query(query, [[id, r]], async (facts, c) => (await execute(facts, c, query)).res);
  const api = reader(options);
  const next = reader({ ...options, ...other, authorize: () => true });
  await reject(
    'cross-snapshot',
    () => point(next, ref, { ...q, snapshotId: other.identity.snapshotId }),
    /wrong ticket binding/,
  );
  await reject('cross-cursor', () => next.modules(limit, cursor), /wrong ticket binding/);
  await reject('tamper', () => point(api, change(ref)), /wrong ticket binding/);
  await reject('tampered-cursor', () => api.modules(limit, change(cursor)), /wrong ticket binding/);
  await reject('wrong-kind', () => point(api, cursor), /wrong ticket version/);
  await reject('wrong-limit', () => api.modules(limit + 1, cursor), /wrong ticket binding/);
  await reject('wrong-catalog', () => api.overview(limit, cursor), /wrong ticket binding/);
  await reject('wrong-target', () => point(api, second.reference), /wrong reference target/);
  await reject('bare', () => api.query(q, [], () => assert.fail()), /wrong targets/);
  await reject(
    'invalid-workspace',
    () =>
      point(
        reader({
          ...options,
          identity: { ...identity, workspaceId: identity.workspaceId + 'x' },
          authorize: () => true,
        }),
      ),
    /wrong ticket binding/,
  );
  await reject(
    'invalid-binding',
    () => point(reader({ ...options, token: change(token) })),
    /wrong ticket binding/,
  );
  await reject(
    'budget',
    () => api.modules(limit, undefined, { statements: 1 }),
    (e) => e.reason === 'budget-exceeded' || e.name === 'StructureReadError',
  );
  await reject(
    'raised-limit',
    () => api.modules(limit, undefined, { statements: 401 }),
    /invalid budget/,
  );
  const [lane, shard, key] = names.point(ref);
  const [, otherShard, otherKey] = names.point(second.reference);
  const altered = key.slice(0, -1) + (key.endsWith('a') ? 'b' : 'a');
  await reject(
    'prefix-only',
    () => point(api, names.reference([lane, shard, altered, id])),
    /missing reference/,
  );
  await reject(
    'physical-substitution',
    () => point(api, names.reference([lane, otherShard, otherKey, id])),
    /missing reference/,
  );
  await reject(
    'revoked',
    () => point(reader({ ...options, authorize: () => false })),
    /access unavailable/,
  );
  let released = false;
  const revoke = reader({ ...options, authorize: () => !released });
  await reject(
    'revoked-before-release',
    () =>
      revoke.query(q, [[id, ref]], async (facts, c) => {
        const answer = (await execute(facts, c, q)).res;
        assert.equal(answer.value[0].id, id);
        released = true;
        return answer;
      }),
    /access unavailable/,
  );
  assert(released);
  const v1 = cases.find((t) => t.label === 'modules' && t.status === 'matched' && t.q.cursor);
  assert(v1);
  await reject('old-cursor', () => api.modules(limit, v1.q.cursor), /wrong ticket version/);
  const stale = { ...v1.q, cursor };
  const check = await api.historical(
    stale,
    async (facts, c) => (await execute(facts, c, stale)).res,
  );
  assert.equal(check.value.result.kind, 'failed');
  failed.push('new-cursor');
  await isolated(options, async (alone) => {
    const fresh = reader(alone);
    assert.equal((await point(fresh)).value.result.value[0].id, id);
    assert.equal((await fresh.modules(limit, cursor)).value.proof, expected.pages[1].response);
    await reject(
      'no-legacy',
      () => fresh.upgrade([id]),
      (e) => e.code === 'ERR_SQLITE_ERROR',
    );
    const db = new Blocks(alone.directory + '/v2', true);
    try {
      assert.equal(
        db.db.prepare("UPDATE blocks SET v=x'00' WHERE k=?").run(Buffer.from(receipt.anchor, 'hex'))
          .changes,
        1,
      );
    } finally {
      db.close();
    }
    await reject(
      'corrupt-manifest',
      () => point(fresh),
      (e) => /zstd|frame|decompres|unknown|damaged|corrupt|invalid/i.test(e.message),
    );
  });
  assert.equal((await point(api)).value.result.value[0].id, id);
  return failed;
}
module.exports = { controls, isolated };
