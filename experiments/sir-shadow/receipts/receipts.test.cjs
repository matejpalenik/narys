'use strict';
const { test } = require('node:test');
const {
  assert,
  I,
  R,
  TS,
  SirDraft,
  app,
  hash,
} = require('../qualification/reference/baseline/env.cjs');
const { Batch, domain } = require('./receipts.cjs');
const { integrity } = require('./adapter.cjs');
const { integrity: full } = require('../qualification/reference/structural.cjs');
const fc = app('fast-check');
const { cases } = require('../dependencies/cases.cjs');

function body(row = 0) {
  let output;
  const old = SirDraft.deterministic;
  SirDraft.deterministic = (b) => (output = I.freeze(b));
  try {
    new TS().extract(cases()[row].x);
    return output;
  } finally {
    SirDraft.deterministic = old;
  }
}

test('reuse a typed subject across revisions only under the same evidence and alias rules', () => {
  const first = body(),
    second = body(1);
  const a = first.records.find((r) => r.kind === 'SourceSpan' && r.path === 'late.ts');
  const b = second.records.find(
    (r) =>
      r.kind === 'SourceSpan' &&
      r.path === 'late.ts' &&
      r.startByte === a.startByte &&
      r.endByteExclusive === a.endByteExclusive,
  );
  assert.notEqual(a.id, b.id);
  const pass = new Batch();
  assert.equal(pass.key(a), pass.key(b));
  assert.notEqual(pass.key(a), pass.key({ ...b, path: b.path + ' ' }));
  assert.notEqual(pass.key(a), pass.key({ ...b, revisionId: b.id }));
  assert.notEqual(pass.key(a), pass.key({ ...b, unexpected: true }));
  const call = first.records.find((r) => r.kind === 'Callable');
  const ids = first.records
    .filter((r) => r.kind === 'SourceSpan')
    .slice(0, 3)
    .map((r) => r.id);
  const multi = { ...call, evidenceIds: ids.slice(0, 2) };
  assert.notEqual(pass.key(multi), pass.key({ ...multi, evidenceIds: [ids[0], ids[0]] }));
  assert.notEqual(pass.key(multi), pass.key({ ...multi, evidenceIds: ids }));
});

test('matching field layout never excuses an invalid current binding', () => {
  const x = body(),
    r = x.records.find((v) => v.kind === 'SourceSpan'),
    batch = new Batch();
  const key = batch.key(r);
  assert(key);
  const run = x.provenance.runs[0].id;
  for (const next of [
    { ...r, id: 'bad' },
    { ...r, identity: { ...r.identity, key: ' ' } },
    { ...r, revisionId: 'missing' },
  ]) {
    const pass = new Batch({ domain: domain(x), entries: new Map([[key, 1]]) });
    assert.throws(
      () => pass.prepare({ ...x, records: [I.freeze(next)], provenance: { runs: [{ id: run }] } }),
      /invalid/,
    );
  }
});

test('closed record properties and cardinality remain enforced on a hit', () => {
  const x = body(),
    r = x.records.find((v) => v.kind === 'SourceSpan'),
    key = new Batch().key(r);
  const bad = [
    { ...r, granularity: 'impossible' },
    { ...r, startLine: 0 },
    { ...r, extra: 1 },
    { ...r, evidenceIds: [r.id, r.id] },
  ];
  for (const item of bad) {
    const pass = new Batch({ domain: domain(x), entries: new Map([[key, 2]]) });
    assert.throws(() => pass.prepare({ ...x, records: [I.freeze(item)] }), /invalid/);
  }
});

function check(snapshot, source, batch) {
  const emitted = [];
  const out = integrity(
    snapshot,
    source,
    () => {},
    batch,
    (f) => emitted.push(f),
  );
  out.envelope('urn:narys:sir:snapshot:' + hash('test envelope'));
  assert.equal(emitted.length, out.facts.n);
  return out.facts;
}

test('repeated inputs, capacity pressure and a changed ontology retain the full ordered digest', () => {
  const x = cases()[0].x,
    snapshot = body();
  const want = full(snapshot, x).facts;
  const initial = new Batch(undefined, 8);
  assert.throws(() => initial.next(), /unfinished/);
  assert.deepEqual(check(snapshot, x, initial), want);
  assert(initial.counts.evicted > 0);
  const prior = initial.next();
  assert.equal(prior.entries.size, 8);
  const next = new Batch(prior, 8);
  assert.deepEqual(check(snapshot, x, next), want);
  assert(next.counts.reusedFacts > 0);
  const other = {
    ...snapshot,
    ontology: { ...snapshot.ontology, modules: [...snapshot.ontology.modules, 'another-module'] },
  };
  const changed = new Batch(prior);
  changed.prepare(other);
  assert.equal(changed.counts.reusedRecords, 0);
  assert.throws(() => changed.next(), /unfinished/);
});

test('record references preserve alias partitions and never rewrite similar-looking literals', () => {
  const b = body(),
    r = b.records.find((v) => v.kind === 'Callable');
  const batch = new Batch();
  const id = (v) => 'urn:narys:sir:record:' + hash(String(v));
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 6 }), { minLength: 2, maxLength: 20 }),
      fc.integer({ min: 30, max: 300 }),
      (values, base) => {
        const a = { ...r, id: id(15), evidenceIds: values.map(id), descriptiveName: id(32) };
        const b = { ...a, id: id(16), evidenceIds: values.map((i) => id(i + base)) };
        const c = { ...b, evidenceIds: [...b.evidenceIds] };
        c.evidenceIds[1] = values[0] === values[1] ? id(500) : c.evidenceIds[0];
        assert(batch.key(a));
        assert.equal(batch.key(a), batch.key(b));
        assert.notEqual(batch.key(c), batch.key(b));
        assert.notEqual(batch.key({ ...a, descriptiveName: id(33) }), batch.key(a));
      },
    ),
    { seed: 317862, numRuns: 256 },
  );
});

test('a new inverse or outgoing association invalidates only the direct-proof shortcut', () => {
  const origin = body(),
    source = cases()[0].x,
    first = new Batch();
  check(origin, source, first);
  const proof = first.next();
  const record = [...R.bySubject(origin)].find(
    (g) => g.localOnly && g.record.kind === 'Return',
  ).record;
  const point = origin.records.find((r) => r.kind === 'ControlPoint');
  assert(proof.entries.get(first.key(record)) > 0);
  const altered = [
    {
      ...origin,
      records: origin.records.map((r) => (r === point ? { ...r, regionId: record.id } : r)),
    },
    {
      ...origin,
      associations: [...origin.associations, { ...origin.associations[0], sourceId: record.id }],
    },
  ];
  for (const s of altered) {
    I.freeze(s);
    const batch = new Batch(proof);
    batch.prepare(s);
    // Inspect the real mapper's selection separately from domain admission.
    const selected = new Set();
    const groups = [
      ...R.bySubject(s, undefined, (r) => {
        selected.add(r);
        return batch.skip(r);
      }),
    ];
    assert(!selected.has(record));
    assert(groups.some((g) => g.record === record && !g.localOnly));
    assert.throws(() => full(s, source));
    assert.throws(() => check(s, source, new Batch(proof)));
  }
});

test('corrupt local cardinality, changed evidence and invalid support cannot pass a warm check', () => {
  const src = cases()[0].x,
    snapshot = body(),
    initial = new Batch();
  check(snapshot, src, initial);
  const prior = initial.next(),
    subject = snapshot.records.find((r) => r.kind === 'SourceSpan');
  const entries = new Map(prior.entries),
    key = initial.key(subject);
  assert(entries.get(key) > 0);
  entries.set(key, entries.get(key) + 1);
  assert.throws(
    () => check(snapshot, src, new Batch({ ...prior, entries })),
    /stale direct assertion count/,
  );
  const group = [...R.bySubject(snapshot)].find(
    (g) => g.localOnly && g.record.evidenceIds.length === 1,
  );
  const r = group.record;
  assert(prior.entries.get(initial.key(r)) > 0);
  const bad = { ...r, evidenceIds: ['urn:narys:sir:record:' + hash('absent')] };
  assert.equal(initial.key(bad), initial.key(r));
  const b = structuredClone(snapshot);
  b.provenance.associations[0].supports[0].runId = 'missing';
  for (const candidate of [
    b,
    { ...snapshot, records: snapshot.records.map((row) => (row === r ? bad : row)) },
  ]) {
    I.freeze(candidate);
    assert.throws(() => full(candidate, src));
    assert.throws(() => check(candidate, src, new Batch(prior)));
  }
});
