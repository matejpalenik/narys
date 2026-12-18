import { expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { TypeScriptBodyCache } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-cache';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const files = {
  'sensor.ts': 'export function read(x: number) { if (x > 0) return x; return -1 }',
  'main.ts': 'import { read } from "./sensor"; export const sample = () => read(42);',
};
function extract(
  revision: string,
  cache?: TypeScriptBodyCache,
  sources: Record<string, string> = files,
  repository = 'synthetic:instruments',
) {
  return new TypeScriptSirAnalysis(cache).extract({
    origin: { repository, revision: 'sha256:' + CanonicalIdentity.sha256(revision) },
    startedAt: '2026-12-01T00:00:00Z',
    files: Object.entries(sources).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
  });
}

function verifyExport(draft: SirDraft) {
  const compact = draft.compact();
  const expanded = SirDraft.assemble(compact.expand());
  expect(compact.result.id).toBe(draft.assembly.id);
  expect(expanded.assembly.id).toBe(draft.assembly.id);
  expect(expanded.candidate().snapshotId).toBe(draft.candidate().snapshotId);
  expect(CanonicalIdentity.serialize(expanded.candidate())).toBe(
    CanonicalIdentity.serialize(draft.candidate()),
  );
}

it('reuses unchanged content and recomputes all occurrence, run and source bindings', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  const first = extract('one', cache);
  const next = extract('two', cache);
  expect(first.assembly.id).toMatch(/^urn:narys:sir:assembly:v1:[0-9a-f]{64}$/);
  expect(first.assembly.reusedPages).toBe(0);
  expect(next.assembly.reusedPages).toBeGreaterThan(0);
  expect(next.assembly.reusedAssertions).toBeGreaterThan(0);
  expect(next.assembly.id).not.toBe(first.assembly.id);
  expect(next.assembly.reusedPages).toBe(next.assembly.pages);
  expect(next.assembly.reusedBlocks).toBe(next.assembly.blocks);
  verifyExport(next);
  verifyExport(first);
  expect(next.assembly.id).toBe(extract('two').assembly.id);
  expect(next.candidate()).toStrictEqual(extract('two').candidate());
  expect(SirDraft.reconstruct(next.candidate()).assembly.id).toBe(next.assembly.id);
  expect(CanonicalIdentity.decodeAssemblyId(next.assembly.id)).toBe(next.assembly.id);
  expect(() => CanonicalIdentity.decodeSnapshotId(next.assembly.id)).toThrow();
  expect(() => CanonicalIdentity.decodeAssemblyId(next.candidate().snapshotId)).toThrow();
  expect(() =>
    CanonicalIdentity.decodeAssemblyId(next.assembly.id.replace(':v1:', ':v2:')),
  ).toThrow();
});

it('matches clean materialization across changed dependencies, removal, restoration and scope switches', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  extract('one', cache);
  for (const [revision, sources] of [
    ['new', { ...files, 'sensor.ts': files['sensor.ts'].replace('> 0', '< 1') }],
    ['drop', { 'main.ts': files['main.ts'] }],
    ['restore', files],
  ] as const) {
    const next = extract(revision, cache, sources);
    const fresh = extract(revision, undefined, sources);
    expect(next.assembly.id).toBe(fresh.assembly.id);
    expect(next.candidate()).toStrictEqual(fresh.candidate());
    verifyExport(next);
  }
  expect(extract('restore', cache, files, 'synthetic:other').assembly.reusedAssertions).toBe(0);
  const disabled = new TypeScriptBodyCache(0, { assembly: true });
  extract('one', disabled);
  const cold = extract('two', disabled);
  expect(cold.assembly.reusedPages).toBe(0);
  expect(cold.assembly.id).toBe(extract('two').assembly.id);
});

it('commits to independent evidence and run metadata, ignoring only set order', () => {
  const draft = extract('one', new TypeScriptBodyCache(undefined, { assembly: true }));
  const { snapshotId, ...body } = draft.candidate();
  const { facts, runs } = body.provenance;
  const reordered = SirDraft.assemble({
    ...body,
    records: [...body.records].reverse(),
    provenance: { ...body.provenance, facts: [...facts].reverse() },
  });
  expect(reordered.assembly.id).toBe(draft.assembly.id);
  expect(reordered.candidate().snapshotId).toBe(snapshotId);
  const [fact, ...others] = facts;
  const run = runs[0];
  const support = fact?.supports[0];
  if (!fact || !run || !support) throw Error('Expected supported knowledge');
  const additional = { ...run, id: run.id + '-independent' };
  const expanded = { ...body.provenance, runs: [...runs, additional] };
  const extraRun = SirDraft.assemble({ ...body, provenance: expanded }, draft.candidate());
  expect(extraRun.assembly.reusedPages).toBe(draft.assembly.pages);
  expect(extraRun.assembly.id).toBe(
    SirDraft.assemble({ ...body, provenance: expanded }).assembly.id,
  );
  const corroborated = SirDraft.assemble({
    ...body,
    provenance: {
      ...expanded,
      facts: [{ ...fact, supports: [support, { ...support, runId: additional.id }] }, ...others],
    },
  });
  expect(extraRun.assembly.id).not.toBe(draft.assembly.id);
  expect(corroborated.assembly.id).not.toBe(extraRun.assembly.id);
  expect(corroborated.assembly.explicitFacts).toBe(1);
  verifyExport(corroborated);
  const witness = body.records.find(
    (r) => r.kind === 'SourceSpan' && !support.evidenceIds.includes(r.id),
  );
  if (!witness || witness.kind !== 'SourceSpan') throw Error('Missing evidence witness');
  const changed = SirDraft.assemble({
    ...body,
    provenance: {
      ...body.provenance,
      facts: [
        { ...fact, supports: [{ ...support, evidenceIds: [...support.evidenceIds, witness.id] }] },
        ...others,
      ],
    },
  });
  expect(changed.assembly.id).not.toBe(draft.assembly.id);
  verifyExport(changed);
  expect(() =>
    SirDraft.assemble({ ...body, provenance: { ...body.provenance, facts: others } }),
  ).toThrow(/missing provenance/);
});

it('binds exact bytes, file membership and coverage even when the code shape stays the same', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  const a = extract('same', cache);
  const b = extract('same', cache, { ...files, 'sensor.ts': files['sensor.ts'] + ' ' });
  expect(b.assembly.id).not.toBe(a.assembly.id);
  expect(b.assembly.reusedPages).toBeGreaterThan(0);
  expect(b.assembly.reusedPages).toBeLessThan(b.assembly.pages);
  expect(b.assembly.id).toEqual(
    extract('same', undefined, { ...files, 'sensor.ts': files['sensor.ts'] + ' ' }).assembly.id,
  );
  const { snapshotId, ...body } = a.candidate();
  const reduced = SirDraft.assemble({ ...body, coverage: body.coverage.slice(1) });
  expect(reduced.assembly.id).not.toBe(a.assembly.id);
  expect(reduced.candidate().snapshotId).not.toBe(snapshotId);
  verifyExport(reduced);
});

it('retains the preceding generation when a later structural graph fails validation', () => {
  const cache = new TypeScriptBodyCache(undefined, { assembly: true });
  const prior = extract('prior', cache);
  const { snapshotId, provenance, ...body } = extract('bad', undefined, {
    'only.ts': 'export const x = 1;',
  }).candidate();
  const first = body.records[0];
  if (!first) throw Error('Missing record');
  expect(() =>
    SirDraft.deterministic(
      {
        ...body,
        records: [...body.records, first],
        provenance: { runs: provenance.runs, associations: provenance.associations },
      },
      cache.assembly,
    ),
  ).toThrow(/Duplicate canonical record/);
  const next = extract('next', cache);
  expect(next.assembly.reusedPages).toBe(prior.assembly.pages);
  expect(next.candidate().snapshotId).not.toBe(snapshotId);
  verifyExport(next);
});

it('preserves canonical membership and freshness under partial cache eviction', () => {
  const cache = new TypeScriptBodyCache(4, { assembly: true });
  const previous = extract('one', cache);
  const current = extract('two', cache);
  expect(current.assembly.reusedBlocks).toBeGreaterThan(0);
  expect(current.assembly.reusedBlocks).toBeLessThan(current.assembly.blocks);
  const { snapshotId, ...body } = current.candidate();
  const stale = SirDraft.assemble(body, previous.candidate());
  expect(stale.assembly.reusedBlocks).toBe(0);
  expect(stale.assembly.id).toBe(current.assembly.id);
  expect(stale.candidate().snapshotId).toBe(snapshotId);
  expect(current.candidate()).toStrictEqual(extract('two').candidate());
});

it('keeps body reuse and the checked v1 root when the extra assembly cache is off', () => {
  const cache = new TypeScriptBodyCache();
  extract('start', cache);
  const draft = extract('later', cache);
  expect(cache.statistics.reused).toBeGreaterThan(0);
  expect(draft.assembly.reusedPages).toBe(0);
  expect(draft.assembly.reusedAssertions).toBe(0);
  expect(draft.assembly.id).toBe(extract('later').assembly.id);
  verifyExport(draft);
});
