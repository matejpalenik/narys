'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { semantic, compare } = require('./compare.cjs');
const { checked, pack, unpack } = require('./receipts.cjs');
const { augment } = require('./augment.cjs');

const support = { basis: 'inferred', evidenceIds: ['a', 'b'], runId: 'second' };
const target = {
  snapshot: { snapshotId: 's' },
  seal: { snapshotId: 's', workspaceId: 'workspace', payloadVersion: '2' },
};
const fragment = {
  version: 1,
  space: 'physical',
  workspace: 'workspace',
  snapshot: 's',
  target,
  base: 'base',
  originalRun: 'original',
  runs: [
    { id: 'current', producer: 'typescript' },
    { id: 'second', producer: 'analysis' },
  ],
  gaps: [{ id: 'gap', subjectId: 'root', kind: 'AnalysisGap' }],
  coverage: [{ subjectId: 'root', gapIds: ['gap'] }],
  facts: [
    support,
    support,
    { ...support, evidenceIds: ['b', 'a'] },
    { ...support, contextId: 'context' },
  ].map((s, i) => ({ subjectId: 'gap', predicateIri: String(i), supports: [s] })),
};

test('factoring preserves order, distinct contexts, multiplicity and exact evidence', () => {
  const p = pack(fragment);
  assert.equal(p.supports.length, 3);
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(p))), fragment);
  p.facts[0].slot = 99;
  assert.throws(() => unpack(p));
});
test('replay requires the signature and the exact workspace and payload version', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const body = JSON.stringify(pack(fragment));
  const row = { body, signature: sign(null, Buffer.from(body), privateKey) };
  assert.deepEqual(checked(publicKey, row, target, 'physical'), fragment);
  assert.throws(() => checked(publicKey, row, target, 'other'));
  assert.throws(() => checked(publicKey, { ...row, body: body + ' ' }, target, 'physical'));
  for (const change of [{ workspaceId: 'other' }, { snapshotId: 'old' }, { payloadVersion: '3' }]) {
    assert.throws(() =>
      checked(publicKey, row, { ...target, seal: { ...target.seal, ...change } }, 'physical'),
    );
  }
});
test('an additional producer cannot silently overwrite a different attribution', async () => {
  const base = {
    snapshot: { snapshotId: 'base' },
    records: (ids) => ids.map((id) => ({ id })),
    coverage: () => [],
    provenance: () => ({
      facts: [{ subjectId: 'root', supports: [{ ...support, runId: 'original' }] }],
      associations: [],
      runs: [],
    }),
  };
  const charges = [];
  const control = { charge: (...args) => charges.push(args) };
  const r = augment(base, fragment, control);
  assert.equal(r.snapshot.snapshotId, 's');
  assert.deepEqual(await r.records(['root', 'gap']), [{ id: 'root' }, ...fragment.gaps]);
  assert.deepEqual(await r.coverage(['root']), fragment.coverage);
  assert.deepEqual(await r.coverage(['other']), []);
  const p = await r.provenance({ subjectIds: ['root', 'gap'], associationIds: [] });
  assert.deepEqual(p.runs, fragment.runs);
  assert.equal(p.facts[0].supports[0].runId, 'current');
  assert.deepEqual(p.facts.slice(1), fragment.facts);
  assert(charges.some(([k, v]) => k === 'bytes' && v > 0));
  assert.throws(() => r.orderedRecords({ kinds: ['AnalysisGap'] }));
  assert.throws(() => augment(base, { ...fragment, base: 'other' }, control));
  await assert.rejects(
    augment(base, { ...fragment, originalRun: 'unexpected' }, control).provenance({
      subjectIds: ['root'],
      associationIds: [],
    }),
  );
});

test('set semantics apply only to raw SIR lookups. Missing evidence and page changes fail', () => {
  const item = (label, x) => ({
    label,
    hash: JSON.stringify(x),
    semantic: semantic(label, x),
    status: 'ready',
  });
  const outcome = (label, x, y) => compare([item(label, x)], [item(label, y)])[0].status;
  assert.equal(outcome('records', [1, 2], [2, 1]), 'set-equal');
  for (const label of ['body', 'modules', 'node-source', 'branch', 'callers']) {
    assert.equal(outcome(label, [1, 2], [2, 1]), 'different');
  }
  assert.equal(outcome('provenance', [support], [{ ...support, evidenceIds: ['a'] }]), 'different');
  assert.equal(outcome('records', [1, 2, 2], [1, 2]), 'different');
  assert.throws(() => compare([item('records', [])], []));
  assert.equal(
    compare(
      [{ label: 'callers', error: 'reader-limit' }],
      [{ label: 'callers', error: 'reader-limit' }],
    )[0].status,
    'unserved',
  );
});

test('isolated additions participate in ordered pages without invented relations', async () => {
  const base = {
    snapshot: { snapshotId: 'base' },
    orderedRecords: (q) => ['a', 'd'].filter((x) => x > (q.after ?? '')).slice(0, q.limit),
    associations: (q) => q.endpointIds,
  };
  const records = [
    { id: 'b', kind: 'System' },
    { id: 'c', kind: 'SourceSpan' },
  ];
  const r = augment(base, { ...fragment, records }, { charge() {} });
  const q = { kinds: ['System'], limit: 2 };
  assert.deepEqual(await r.orderedRecords(q), ['a', 'b']);
  assert.deepEqual(await r.orderedRecords({ ...q, after: 'b' }), ['d']);
  assert.deepEqual(r.associations({ endpointIds: ['a', 'b'] }), ['a']);
  assert.deepEqual(r.associations({ endpointIds: ['b'] }), []);
  assert.deepEqual(r.associations({ endpointIds: ['a'], oppositeIds: ['b'] }), []);
  assert.deepEqual(r.orderedTargets({ sourceId: 'b' }), []);
});

test('the supplementary excerpt needs matching file, span, origin, revision and bytes', () => {
  const { excerpt } = require('./scoped.cjs');
  const { hash } = require('node:crypto');
  const bytes = Buffer.from('source');
  const span = {
    kind: 'SourceSpan',
    id: 's',
    path: 'x',
    revisionId: 'r',
    fileSha256: hash('sha256', bytes),
    startByte: 0,
    endByteExclusive: bytes.length,
    startLine: 1,
    endLine: 1,
  };
  const extra = { spanId: span.id, excerptSha256: span.fileSha256, data: bytes.toString('base64') };
  const p = {
    revision: 'commit',
    records: [span],
    extraBytes: [extra],
    target: { snapshot: { sourceRevisionId: 'r' }, origins: [{ repositoryIdentifier: 'origin' }] },
  };
  const location = {
    ...span,
    origin: 'primary',
    repositoryIdentifier: 'origin',
    revisionIdentifier: 'commit',
  };
  const c = { charge() {} };
  assert.deepEqual(excerpt(p, location, c).value.bytes, bytes);
  for (const patch of [
    { origin: 'dependency' },
    { revisionIdentifier: 'old' },
    { path: 'other' },
    { fileSha256: 'changed' },
    { revisionId: 'previous' },
    { endLine: 2 },
    { startByte: 1 },
  ]) {
    assert.equal(excerpt(p, { ...location, ...patch }, c).kind, 'failed');
  }
  assert.equal(
    excerpt(
      { ...p, extraBytes: [{ ...extra, data: Buffer.from('change').toString('base64') }] },
      location,
      c,
    ).kind,
    'failed',
  );
});

test('the local test session refuses missing, changed or ambiguous input', async () => {
  const { offline, propose } = require('./session.cjs');
  const input = {
    identity: { runId: 'test', federationSha256: '0'.repeat(64) },
    files: new Map(),
    authorize: async () => {},
    rememberSubmission: () => {},
  };
  assert.throws(() => propose(input));
  const path = 'source/package.json';
  const contents = JSON.stringify({ name: 'events', description: 'Route events' }, null, 2);
  input.files.set(path, Buffer.from(contents));
  const client = offline(),
    signal = new AbortController().signal;
  const receipt = await client.start(input, signal);
  const observed = await client.observe(receipt, input.authorize, signal);
  assert.equal(JSON.parse(observed.findings).findings[0].purpose, 'Route events');
  await client.verifyInputs(receipt, input, signal);
  input.files.set(path, Buffer.from(contents.replace('events', 'jobs')));
  await assert.rejects(client.verifyInputs(receipt, input, signal));
  input.files.set(path, Buffer.from(contents.replace('{', '{\n"name": "events",')));
  assert.throws(() => propose(input));
});
