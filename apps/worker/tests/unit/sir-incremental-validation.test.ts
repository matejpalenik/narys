import Ajv2020 from 'ajv/dist/2020.js';
import { JsonSchemaUniqueItems } from '@narys/semantic-model/infrastructure/serialization/json-schema-unique-items';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { JenaQueryInputs } from '../../src/feature/semantic-model/infrastructure/ontology/jena-query-inputs';
import { expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraftSchema } from '@narys/semantic-model/infrastructure/serialization/sir-draft-schema';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSchemaError } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { TypeScriptBodyCache } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-cache';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const schema = new SirDraftSchema();
const build = (revision: string, cache: TypeScriptBodyCache, rate = 4) =>
  new TypeScriptSirAnalysis(cache).extract({
    origin: { repository: 'synthetic:freight', revision: CanonicalIdentity.sha256(revision) },
    startedAt: '2026-12-01T00:00:00Z',
    files: [
      {
        path: 'freight.ts',
        bytes: Buffer.from(`export function charge(n: number) { return n * ${rate}; }`),
      },
    ],
  });

it('checks new occurrences and reuses only immutable terms accepted by this validator', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  const first = build('initial', cache);
  const next = build('edit', cache, 7);
  for (const draft of [first, next]) {
    expect(schema.payload(draft.candidate())).toBe(draft.candidate());
    const stats = schema.validateDraft(draft);
    expect(stats.reusedTerms > 0).toBe(draft === next);
    expect(stats.checkedTerms).toBeGreaterThan(0);
    expect(stats.checkedTerms + stats.reusedTerms + stats.repeatedTerms).toBe(
      draft.candidate().provenance.facts.length,
    );
    expect(stats.repeatedSupports).toBeGreaterThan(0);
  }
  expect(schema.validateDraft(SirDraft.reconstruct(next.candidate())).reusedTerms).toBe(0);
});

it('does not give a new envelope, producer or coverage a pass on the strength of old values', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  const base = build('base', cache);
  schema.validateDraft(base);
  const { snapshotId, ...body } = build('edited', cache).candidate();
  const duplicate = { ...body, coverage: [...body.coverage, ...body.coverage] };
  expect(() => schema.payload({ ...duplicate, snapshotId })).toThrow(SirSchemaError);
  expect(() => SirDraft.assemble(duplicate)).toThrow(/Coverage/);
  for (const fields of [
    { ...body, extra: true },
    { ...body, coverage: body.coverage.map((c) => ({ ...c, extra: true })) },
    {
      ...body,
      provenance: {
        ...body.provenance,
        runs: body.provenance.runs.map((r) => ({ ...r, startedAt: 'invalid' })),
      },
    },
  ]) {
    const bad = SirDraft.assemble(fields);
    expect(bad.candidate().snapshotId).not.toBe(snapshotId);
    expect(() => schema.payload(bad.candidate())).toThrow(SirSchemaError);
    expect(() => schema.validateDraft(bad)).toThrow(SirSchemaError);
  }
  expect(() =>
    schema.validateDraft(Object.freeze({ candidate: () => base.candidate() }) as SirDraft),
  ).toThrow();
});

const directory = dirname(
  createRequire(import.meta.url).resolve('@narys/ontology/federation.json'),
);
const workflow = readFileSync(
  join(directory, 'software/queries/workflow-integrity-violations.rq'),
  'utf8',
);
const entry = 'urn:uuid:690df93e-f96d-51d4-8ba8-c3b6b0a82279';
const owner = 'urn:uuid:b1b1156c-b200-5db0-8d9b-aff19fe4ddea';
const occurrence = (key: string) => 'urn:narys:sir:record:' + CanonicalIdentity.sha256(key);
it('reuses an entire query only across a bijection, including negated ownership and new targets', () => {
  function input(key: string, change?: 'lost' | 'different' | 'new' | 'unrelated') {
    const q = JenaQueryInputs.compile(workflow);
    if (!q) throw Error('Expected the pinned workflow query');
    const flow = occurrence(key),
      step = occurrence(key + 'step');
    q.add(flow, entry, `<${step}>`);
    if (change !== 'lost')
      q.add(step, owner, `<${change === 'different' ? occurrence('other') : flow}>`);
    if (change === 'new') q.add(flow, entry, `<${occurrence('new')}>`);
    if (change === 'unrelated') q.add(flow, 'urn:other', '"hello"');
    return q.digest();
  }
  expect(input('second')).toBe(input('first'));
  expect(input('second', 'unrelated')).toBe(input('first'));
  for (const key of ['lost', 'different', 'new'] as const)
    expect(input('second', key)).not.toBe(input('first'));
  expect(JenaQueryInputs.compile(workflow + '\n# drift')).toBeUndefined();
  expect(JenaQueryInputs.compile('SELECT * WHERE {?s ?p ?o}')).toBeUndefined();
});

it('includes every member of the backend relation set and every transitive edge', () => {
  const text = readFileSync(
    join(directory, 'backend/queries/relationship-integrity-violations.rq'),
    'utf8',
  );
  const q = JenaQueryInputs.compile(text);
  expect(q).toBeDefined();
  const predicates = [...text.matchAll(/<(urn:uuid:[^>]+)>/g)].map(([, p]) => p);
  for (const p of predicates) expect(q?.predicates.has(p ?? '')).toBe(true);
  const core = readFileSync(
    join(directory, 'software/queries/relationship-integrity-violations.rq'),
    'utf8',
  );
  const graph = JenaQueryInputs.compile(core);
  expect(graph?.predicates.has('http://www.w3.org/1999/02/22-rdf-syntax-ns#type')).toBe(true);
  expect(graph?.predicates.has('http://www.w3.org/2000/01/rdf-schema#subClassOf')).toBe(true);
});

it('partitions only on keys that participate in JSON equality even at the large-array boundary', () => {
  const ajv = new Ajv2020();
  JsonSchemaUniqueItems.register(ajv);
  const check = ajv.compile({ type: 'array', uniqueItems: true });
  const all = Array.from({ length: 16_383 }, (_, i) => ({ id: String(i) }));
  expect(check([...all, { id: 'unique' }])).toBe(true);
  for (const duplicate of [
    {
      get id() {
        return '0';
      },
    },
    Object.defineProperty({ id: '0' }, 'subjectId', { value: 'other' }),
    new Proxy(
      { id: '0', subjectId: 'other' },
      { ownKeys: (target) => Object.keys(target).filter((key) => key !== 'subjectId') },
    ),
    new Proxy(
      { id: 'separate' },
      {
        get(target, key): unknown {
          const value: unknown = Reflect.get(target, key);
          return key === 'id' ? '0' : value;
        },
      },
    ),
  ]) {
    expect(check([...all, duplicate])).toBe(false);
  }
});

it('uses full JSON equality for colliding predicates, supports and large groups', () => {
  const snapshot = build('more', new TypeScriptBodyCache()).candidate();
  const first = snapshot.provenance.facts[0];
  if (!first) throw Error('Expected provenance');
  const unusual = { ...first, supports: [...first.supports, ...first.supports] };
  expect(JsonSchemaUniqueItems.uniqueFacts([first, unusual])).toBe(true);
  const copy = {
    object: first.object,
    predicateIri: first.predicateIri,
    subjectId: first.subjectId,
    supports: first.supports,
  };
  expect(JsonSchemaUniqueItems.uniqueFacts([first, unusual, copy])).toBe(false);
  const group = Array.from({ length: 33 }, (_, i) => ({
    ...first,
    object: { kind: 'iri' as const, value: 'urn:valid:' + i },
  }));
  expect(JsonSchemaUniqueItems.uniqueFacts(group)).toBe(true);
  expect(JsonSchemaUniqueItems.uniqueFacts([...group, first, copy])).toBe(false);
});
