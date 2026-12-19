'use strict';
const { test } = require('node:test');
const { assert, workspace } = require('./common.cjs');
const {
  PostgresSirDirectory,
} = require('../../../packages/shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-directory.ts');
const { capture } = require('./capture.cjs');
const records = ['a', 'b', 'a'].map((path, i) => ({
  kind: 'SourceSpan',
  path,
  evidenceIds: [],
  id: String(i),
}));
function directory(key = 'first', owner = workspace) {
  return new PostgresSirDirectory(owner, key, { records });
}
test('observe actual positions, including padding and interleaved file groups', async () => {
  const original = PostgresSirDirectory.prototype.bind;
  const index = directory();
  const { positions, key } = await capture(records, () =>
    assert.deepEqual(
      records.map((r) => index.bind(r, 'digest')),
      [0, 128, 1],
    ),
  );
  assert.equal(key, 'first');
  assert.deepEqual([...positions], [0, 128, 1]);
  assert.equal(PostgresSirDirectory.prototype.bind, original);
});
for (const [label, write] of [
  ['incomplete', (a) => a.bind(records[0], 'digest')],
  ['wrong order', (a) => a.bind(records[1], 'digest')],
  ['wrong owner', () => directory('first', 'other').bind(records[0], 'digest')],
  [
    'changed key',
    (a) => {
      a.bind(records[0], 'digest');
      directory('second').bind(records[1], 'digest');
    },
  ],
  [
    'aborted',
    (a) => {
      a.bind(records[0], 'digest');
      throw Error('interrupted');
    },
  ],
]) {
  test('restore original binder after ' + label + ' publication', async () => {
    const original = PostgresSirDirectory.prototype.bind;
    const index = directory();
    await assert.rejects(
      capture(records, () => write(index)),
      label === 'aborted' ? /interrupted/ : assert.AssertionError,
    );
    assert.equal(PostgresSirDirectory.prototype.bind, original);
  });
}
