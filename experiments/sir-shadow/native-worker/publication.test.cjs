'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeLane, replayLane, verifyRetained, retainedProof } = require('./delta.cjs');

test('ordered reuse preserves additions, moves, duplicate facts and changed supports', () => {
  const a = { subjectId: 'owner', supports: [{ runId: 'producer', evidenceIds: ['a', 'b'] }] };
  const b = { subjectId: 'other', supports: [] };
  const changed = { ...a, supports: [{ runId: 'producer', evidenceIds: ['b', 'a'] }] };
  for (const [before, after] of [
    [
      [a, a, b],
      [b, a, a, changed],
    ],
    [[a, b], [a]],
    [[a], [changed, a]],
    [
      [a, b],
      [a, b],
    ],
    [[], [a, b]],
  ]) {
    const delta = JSON.parse(JSON.stringify(describeLane(before, structuredClone(after))));
    assert.deepEqual(replayLane(before, delta), after);
  }
  const delta = describeLane([a, b], [a, b]);
  assert.equal(delta.rows.length, 0);
  assert.throws(() => replayLane([a], delta));
});

test('missing, corrupt or duplicate retained evidence prevents publication', () => {
  const { hash } = require('node:crypto');
  const r = {
    spanId: 's',
    revisionId: 'r',
    origin: { repository: 'p', revision: 'h' },
    span: { id: 's', path: 'x', startByte: 0, endByteExclusive: 2 },
    bytes: Buffer.from('ab'),
    excerptSha256: hash('sha256', 'ab'),
  };
  const receipt = retainedProof([r]);
  assert.deepEqual(verifyRetained(receipt, [r], new Set()), []);
  for (const v of [
    [],
    [r, r],
    [{ ...r, bytes: Buffer.from('ba') }],
    [{ ...r, revisionId: 'q' }],
    [{ ...r, span: { ...r.span, path: 'y' } }],
  ])
    assert.throws(() => verifyRetained(receipt, v, new Set()));
});

test('only an exact permutation of established facts can back a scoped read', () => {
  const { readable } = require('./delta.cjs');
  const a = { subjectId: 'x' },
    b = { subjectId: 'y' };
  const base = {
    facts: [a, b],
    links: [],
    associations: [],
    coverage: [],
    records: [],
    contexts: [],
  };
  const compute = (facts) =>
    readable(
      base,
      {
        header: {},
        extraBytes: [],
        plan: Object.fromEntries(
          Object.entries(base).map(([k, rows]) => [
            k,
            describeLane(rows, k === 'facts' ? facts : rows),
          ]),
        ),
      },
      {},
    );
  assert.equal(compute([b, a]), true);
  assert.equal(compute([b, b]), false);
  assert.equal(compute([b]), false);
  assert.equal(compute([b, { ...a, supports: [] }]), false);
});

test('native replay preserves context, producer conflicts, dependencies and provenance outside the scoped reader', () => {
  const { delta, restorePublished, structuralStamp } = require('./delta.cjs');
  const { overlay } = require('./receipt.cjs');
  const run = { id: 'deterministic', producer: 'compiler', producerVersion: '2' };
  const fact = {
    subjectId: 'x',
    predicate: 'role',
    supports: [{ runId: run.id, evidenceIds: ['old'] }],
  };
  const base = {
    snapshotId: 'before',
    sourceRevisionId: 'r',
    records: [{ id: 'x' }],
    associations: [],
    contexts: [],
    coverage: [],
    provenance: { runs: [run], facts: [fact], associations: [] },
  };
  const extra = { id: 'claim', producer: 'model', producerVersion: '5' };
  const supports = [
    { runId: extra.id, contextId: 'build', evidenceIds: ['e2', 'e1'] },
    ...fact.supports,
  ];
  const next = {
    ...base,
    snapshotId: 'after',
    records: [...base.records, { id: 'y', origin: 'dependency' }],
    contexts: [{ id: 'build' }],
    associations: [{ sourceId: 'x', targetId: 'y' }],
    coverage: [{ subjectId: 'y', gapIds: ['unresolved'] }],
    provenance: {
      runs: [run, extra],
      facts: [{ ...fact, supports }, fact],
      associations: [{ associationId: 'ref', supports }],
    },
  };
  const stage = {
    pin: { origin: { id: 'r' }, run, ordered: structuralStamp(base, run) },
    retained: retainedProof([]),
  };
  const evidence = { snapshotId: 'after', entries: () => [] };
  const p = JSON.parse(
    JSON.stringify({ snapshot: 'after', delta: delta(base, next, evidence, stage) }),
  );
  assert.equal(p.delta.readable, false);
  assert.throws(() => overlay(p), /unsupported compact reader/);
  assert.deepEqual(restorePublished(base, p), next);
  p.delta.plan.links.rows[0].supports[0].evidenceIds.reverse();
  assert.throws(() => restorePublished(base, p), { name: 'AssertionError' });
  assert.throws(
    () => delta({ ...base, records: [] }, next, evidence, stage),
    /structural content differs/,
  );
});

test('the evidence overlay retains the revision required by the app excerpt lookup', () => {
  const { overlay } = require('./receipt.cjs');
  const { excerpt } = require('../integration/scoped.cjs');
  const { hash } = require('node:crypto');
  const span = {
    kind: 'SourceSpan',
    id: 's',
    path: 'x',
    revisionId: 'r',
    startByte: 0,
    endByteExclusive: 2,
  };
  const bytes = Buffer.from('é');
  const location = {
    ...span,
    origin: 'primary',
    repositoryIdentifier: 'origin',
    revisionIdentifier: 'rev',
  };
  const data = overlay({
    revision: 'rev',
    target: { origins: [{ repositoryIdentifier: 'origin' }], snapshot: { sourceRevisionId: 'r' } },
    delta: {
      readable: true,
      plan: { records: { rows: [span] }, coverage: { rows: [] }, facts: { rows: [] } },
      extraBytes: [
        { spanId: 's', data: bytes.toString('base64'), excerptSha256: hash('sha256', bytes) },
      ],
    },
  });
  const budget = {
    charge: (unit, n) => {
      assert.equal(unit, 'bytes');
      assert.equal(n, 2);
    },
  };
  assert.deepEqual(excerpt(data, location, budget).value.bytes, bytes);
  assert.equal(
    excerpt(data, { ...location, revisionIdentifier: 'different' }, budget).kind,
    'failed',
  );
});
