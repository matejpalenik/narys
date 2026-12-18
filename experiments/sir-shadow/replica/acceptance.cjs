'use strict';
const { DatabaseSync } = require('node:sqlite');
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { sample } = require('./input.cjs');
const { trial } = require('./trial.cjs');
const { full } = require('./oracle.cjs');
const { compare } = require('./compare.cjs');

async function run() {
  const { S } = process.env;
  const archive = S + '/native';
  const base = fs.mkdtempSync(S + '/test-');
  const cases = [];
  let granted = true;
  const events = [];
  const options = {
    workspaceId: 'test',
    authorize: (scope) => granted && scope.workspaceId === 'test',
    archive,
    directory: base + '/index',
  };
  for (const index of [0, 1, 2]) {
    const { primary, source, inputScope } = await full(sample(index));
    const input = { ...options, index, primary, source, inputScope };
    const replica = await trial(input);
    const comparison = await compare(replica, primary, source);
    cases.push({ replica, input, ...comparison });
    log({ index, ...comparison.summary, preparation: replica.preparation });
  }
  const [old, same, changed] = cases;
  assert.notEqual(old.summary.publicId, same.summary.publicId);
  assert.notEqual(same.summary.publicId, changed.summary.publicId);
  const oldScope = old.replica.identity;
  assert(old.first);
  const page = {
    kind: 'page',
    snapshotId: oldScope.snapshotId,
    scope: { kind: 'modules' },
    limit: 2,
    cursor: old.first,
  };
  assert.equal((await old.ask(page)).kind, 'ready');
  assert.equal(
    (await same.ask({ ...page, snapshotId: same.summary.publicId })).reason,
    'invalid-selection',
  );
  events.push('old-page-after-advancement', 'stale-cursor');
  await assert.rejects(
    trial({ ...old.input, primary: old.input.primary.serialize() }),
    /admitted primary/,
  );
  await assert.rejects(trial({ ...same.input, index: 0 }), /wrong archive binding/);
  await assert.rejects(
    trial({ ...old.input, inputScope: '0'.repeat(64) }),
    /wrong archive binding/,
  );
  await assert.rejects(trial({ ...old.input, source: { read: () => undefined } }));
  events.push('unadmitted-primary', 'foreign-pin', 'foreign-input', 'missing-source');
  const shouldNotRead = () => assert.fail('forbidden read');
  const primaryResult = { kind: 'ready', value: { sentinel: 'primary' } };
  const authority = () => primaryResult;
  await assert.rejects(
    old.replica.compare({ ...oldScope, workspaceId: 'other' }, shouldNotRead, shouldNotRead),
    /wrong scope/,
  );
  await assert.rejects(
    old.replica.compare(same.replica.identity, shouldNotRead, shouldNotRead),
    /wrong scope/,
  );
  const refusal = { kind: 'failed', reason: 'unavailable' };
  const denied = await old.replica.compare(oldScope, () => refusal, shouldNotRead);
  assert.equal(denied.status, 'primary-only');
  assert.equal(denied.result, refusal);
  const uncertain = await old.replica.compare(oldScope, () => ({ kind: 'unknown' }), shouldNotRead);
  assert.equal(uncertain.status, 'primary-only');
  granted = false;
  await assert.rejects(
    old.replica.compare(oldScope, shouldNotRead, shouldNotRead),
    /access unavailable/,
  );
  granted = true;
  await assert.rejects(
    old.replica.compare(
      oldScope,
      () => {
        granted = false;
        return primaryResult;
      },
      shouldNotRead,
    ),
    /access unavailable/,
  );
  granted = true;
  await assert.rejects(
    old.replica.compare(oldScope, authority, () => {
      granted = false;
      return primaryResult;
    }),
    /access unavailable/,
  );
  granted = true;
  events.push(
    'wrong-workspace',
    'wrong-snapshot',
    'primary-denial',
    'unknown-state',
    'revoked-before',
    'revoked-after-primary',
    'revoked-during-shadow',
  );
  const bad = await old.replica.compare(oldScope, authority, () => ({
    kind: 'ready',
    value: { sentinel: 'shadow' },
  }));
  assert.equal(bad.result, primaryResult);
  assert.equal(bad.status, 'diverged');
  const next = await old.replica.compare(oldScope, authority, shouldNotRead);
  assert.equal(next.result, primaryResult);
  assert.equal(next.status, 'quarantined');
  assert.equal(
    (await same.replica.compare(same.replica.identity, authority, authority)).status,
    'matched',
  );
  events.push('divergence', 'quarantine', 'independent-pin');
  const damaged = base + '/damaged';
  const candidate = await trial({ ...changed.input, directory: damaged });
  const db = new DatabaseSync(damaged + '/blocks.sqlite');
  try {
    db.exec('UPDATE blocks SET v=zeroblob(4)');
  } finally {
    db.close();
  }
  const corrupted = await candidate.compare(candidate.identity, authority, authority);
  assert.equal(corrupted.status, 'unavailable');
  assert.equal(corrupted.result, primaryResult);
  const failed = await candidate.compare(candidate.identity, authority, shouldNotRead);
  assert.equal(failed.status, 'quarantined');
  events.push('corrupt-directory');
  const limited = await same.replica.compare(same.replica.identity, authority, (_, control) => {
    control.charge('rows', 24001);
  });
  assert.equal(limited.status, 'budget');
  assert.equal(limited.result, primaryResult);
  assert.equal(
    (await same.replica.compare(same.replica.identity, authority, authority)).status,
    'matched',
  );
  events.push('budget', 'retry');
  log({ events });
}
run().catch((e) => {
  console.error(
    e.message,
    e.stack
      ?.split('\n')
      .filter((line) => line.startsWith('    at '))
      .slice(0, 4),
  );
  process.exitCode = 1;
});
