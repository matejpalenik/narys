import { expect, it, vi } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type AssemblyId,
} from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import {
  ExtractionRun,
  ExtractionPhase,
} from '../../src/feature/semantic-model/domain/extraction-run';
import { TypeScriptBodyCache } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-cache';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const schema = new SirSnapshotSchema();
const text = 'export function cost(n: number) { if (n > 3) return n * 2; return 0; }';
const primary = { repository: 'synthetic:billing', revision: CanonicalIdentity.sha256('initial') };
const acquired = { primary, dependencies: [], source: { read: () => Buffer.from(text) } };
const cache = () => new TypeScriptBodyCache(undefined, { assembly: true });
function build(revision = primary.revision, reuse?: TypeScriptBodyCache, code = text) {
  return new TypeScriptSirAnalysis(reuse).extract({
    origin: { ...primary, revision },
    startedAt: '2026-12-01T00:00:00Z',
    files: [{ path: 'fees.ts', bytes: Buffer.from(code) }],
  });
}
function gates(draft: SirDraft) {
  return {
    validate: vi.fn((s: Snapshot) => {
      schema.payload(s);
    }),
    reproduce: vi.fn(() => ({ id: draft.assembly.id, snapshotId: draft.candidate().snapshotId })),
  };
}
const ontology = { verify: vi.fn(async () => {}) };

it('admits a checked v1 root and its exact draft.4 export after all gates pass', async () => {
  const draft = build(primary.revision, cache());
  const proof = gates(build());
  const grant = await SirSnapshot.admitNative(draft, draft.assembly.id, acquired, ontology, proof);
  expect(proof.validate).toHaveBeenCalledWith(draft.candidate());
  expect(proof.reproduce).toHaveBeenCalledOnce();
  expect(grant.nativeId).toBe(draft.assembly.id);
  expect(grant.serialize()).toBe(draft.candidate());
  expect(Object.isFrozen(grant)).toBe(true);
  const restored = await SirSnapshot.admitNative(
    draft.compact(),
    draft.assembly.id,
    acquired,
    ontology,
    proof,
  );
  expect(restored.serialize().snapshotId).toBe(grant.serialize().snapshotId);
  expect(restored.nativeId).toBe(grant.nativeId);
});

it('rejects a stale or unknown root, mismatched export, lost authority and unavailable evidence', async () => {
  const draft = build();
  const stale = build(primary.revision, undefined, text.replace('3', '4'));
  const check = (id: AssemblyId, proof = gates(draft)) =>
    SirSnapshot.admitNative(draft, id, acquired, ontology, proof);
  await expect(check(stale.assembly.id)).rejects.toThrow(/root/);
  await expect(check(draft.assembly.id.replace(':v1:', ':v8:') as AssemblyId)).rejects.toThrow(
    /unsupported/,
  );
  await expect(check(draft.assembly.id, gates(stale))).rejects.toThrow(/derivation/);
  const changed = gates(draft);
  changed.reproduce.mockReturnValue({
    id: draft.assembly.id,
    snapshotId: stale.candidate().snapshotId,
  });
  await expect(check(draft.assembly.id, changed)).rejects.toThrow(/derivation/);
  const invalid = gates(draft);
  invalid.validate.mockImplementation(() => {
    throw Error('schema failed');
  });
  await expect(check(draft.assembly.id, invalid)).rejects.toThrow('schema failed');
  const lost = gates(draft);
  lost.reproduce.mockImplementation(() => {
    throw Error('producer unavailable');
  });
  await expect(check(draft.assembly.id, lost)).rejects.toThrow('producer unavailable');
  await expect(
    SirSnapshot.admitNative(
      draft,
      draft.assembly.id,
      { ...acquired, source: { read: () => undefined } },
      ontology,
      gates(draft),
    ),
  ).rejects.toThrow(/evidence/i);
  await expect(
    SirSnapshot.admitNative(
      draft,
      draft.assembly.id,
      acquired,
      {
        verify: () => Promise.reject(new Error('global rule failed')),
      },
      gates(draft),
    ),
  ).rejects.toThrow('global rule failed');
  await expect(
    SirSnapshot.admitNative(stale.compact(), draft.assembly.id, acquired, ontology, gates(draft)),
  ).rejects.toThrow(/root/);
});

it('reuses verified local terms across revisions and verifies the new subjects, evidence and run', () => {
  const reuse = cache();
  const a = build(primary.revision, reuse);
  const b = build(CanonicalIdentity.sha256('next'), reuse);
  expect(a.integrity.reusedTerms).toBe(0);
  expect(b.integrity.reusedTerms).toBeGreaterThan(0);
  expect(b.candidate()).toStrictEqual(build(CanonicalIdentity.sha256('next')).candidate());
  expect(SirDraft.reconstruct(b.candidate()).assembly.id).toBe(b.assembly.id);
  const { snapshotId, provenance, ...body } = b.candidate();
  const only = body.records.filter((r) => r.kind !== 'SourceSpan');
  expect(() =>
    SirDraft.deterministic(
      {
        ...body,
        records: only,
        provenance: { runs: provenance.runs, associations: provenance.associations },
      },
      reuse.assembly,
    ),
  ).toThrow();
  expect(build(primary.revision, reuse).candidate().snapshotId).not.toBe(snapshotId);
});

it('reuses only exact proven groups and rejects omissions or changed support during binding', () => {
  const draft = build(primary.revision, cache());
  const base = draft.candidate();
  const { snapshotId, ...body } = base;
  const { facts } = base.provenance;
  const bind = (entries: typeof facts) =>
    SirDraft.assemble({ ...body, provenance: { ...body.provenance, facts: entries } }, base);
  const copy = bind([...facts]);
  expect(copy.integrity.reusedSubjects).toBeGreaterThan(0);
  expect(copy.candidate().snapshotId).toBe(snapshotId);
  expect(copy.assembly.id).toBe(draft.assembly.id);
  expect(bind(structuredClone(facts)).integrity.reusedSubjects).toBe(0);
  const index = facts.findIndex((f) =>
    body.records.some((r) => r.kind === 'SourceSpan' && r.id === f.subjectId),
  );
  const fact = facts[index];
  if (!fact) throw Error('Missing span fact');
  expect(() => bind(facts.filter((f) => f !== fact))).toThrow(/missing provenance/);
  expect(() => bind([...facts, fact])).toThrow(/unique/);
  expect(() => bind(facts.map((f) => (f === fact ? { ...f, supports: [] } : f)))).toThrow(
    /requires provenance/,
  );
  expect(() =>
    bind(
      facts.map((f) => (f === fact ? { ...f, object: { kind: 'iri', value: 'urn:foreign' } } : f)),
    ),
  ).toThrow(/unique/);
  expect(() =>
    SirDraft.assemble({ ...body, provenance: { ...body.provenance, runs: [] } }, base),
  ).toThrow(/support/);
});

it('rejects hidden producer fields before they can seed a proof or a reusable term', () => {
  const base = build().candidate();
  const { snapshotId, provenance, ...body } = base;
  const span = body.records.find((record) => record.kind === 'SourceSpan');
  if (!span) throw Error('Expected evidence');
  const reuse = cache();
  const produce = (records: Snapshot['records']) =>
    SirDraft.deterministic(
      {
        ...body,
        records,
        provenance: { runs: provenance.runs, associations: provenance.associations },
      },
      reuse.assembly,
    );
  const hidden = Object.defineProperty({ ...span }, 'descriptiveName', {
    value: 'cached only',
    enumerable: false,
  });
  expect(() => produce(body.records.map((r) => (r === span ? hidden : r)))).toThrow(
    /canonical JSON/i,
  );
  expect(produce(body.records).candidate().snapshotId).toBe(snapshotId);
});

it('rejects shadowed evidence iteration, exotic prototypes and forged checked drafts', async () => {
  const draft = build();
  const base = draft.candidate();
  const { snapshotId, provenance, ...body } = base;
  const record = body.records.find((r) => r.evidenceIds.length > 0);
  if (!record) throw Error('Expected evidence');
  const ids = Object.defineProperty([...record.evidenceIds], Symbol.iterator, {
    value: () => [][Symbol.iterator](),
  });
  const candidate = {
    ...body,
    records: body.records.map((r) => (r === record ? { ...record, evidenceIds: ids } : r)),
    provenance: { runs: provenance.runs, associations: provenance.associations },
  };
  expect(() => SirDraft.deterministic(candidate, cache().assembly)).toThrow(/canonical JSON/i);
  const exotic = { ...record };
  Object.setPrototypeOf(exotic, { descriptiveName: 'uncommitted' });
  expect(() => CanonicalIdentity.freeze(exotic)).toThrow(/canonical JSON/i);
  await expect(
    SirSnapshot.admitNative(
      new Proxy(draft, {}),
      draft.assembly.id,
      acquired,
      ontology,
      gates(draft),
    ),
  ).rejects.toThrow(/root/);
  expect(base.snapshotId).toBe(snapshotId);
});

it('pins the admission mode through publication and rejects matching labels without a grant', async () => {
  const draft = build();
  const run = ExtractionRun.start({
    runId: 'probe',
    workspaceId: 'billing',
    publicationGeneration: 1,
    origin: primary,
  });
  const digest = CanonicalIdentity.sha256('control');
  run.beginInventory();
  run.completeInventory(digest);
  run.beginStructuralAnalysis();
  run.completeStructuralAnalysis(digest);
  run.beginSemanticEnrichment();
  run.recordSemanticArtifact(digest);
  run.completeSemanticEnrichment();
  run.beginReconciliation();
  const pin = run.registerCandidate(draft, 'native');
  const legacy = await SirSnapshot.admit(draft, acquired, ontology, { verify: async () => {} });
  expect(() => run.recordAdmission(legacy)).toThrow(/candidate/);
  const grant = await SirSnapshot.admitNative(draft, pin, acquired, ontology, gates(draft));
  expect(() => run.recordAdmission(new Proxy(grant, {}))).toThrow(/candidate/);
  expect(run.status().phase).toBe(ExtractionPhase.CandidateReady);
  run.recordAdmission(grant);
  expect(run.status().phase).toBe(ExtractionPhase.Admitted);
  expect(run.matchesCandidate(legacy)).toBe(false);
  expect(run.matchesCandidate(grant)).toBe(true);
});

it('rechecks a frozen parent when a new child contributes an inverse statement', () => {
  const base = build(primary.revision, cache()).candidate();
  const { snapshotId, provenance, ...body } = base;
  const parent = body.records.find((r) => r.kind === 'Return');
  const action = body.records.find((r) => r.kind === 'Evaluation');
  if (!parent || !action) throw Error('Missing expressions');
  const identity = { ...action.identity, key: 'new evaluation' };
  const id = CanonicalIdentity.recordId<'Evaluation'>(primary, identity);
  const child = {
    ...action,
    identity,
    id,
    placement: { kind: 'child' as const, parentId: parent.id, sourceOrder: 1 },
  };
  const extended = { ...body, records: [...body.records, child] };
  const reference = SirDraft.deterministic({
    ...extended,
    provenance: { runs: provenance.runs, associations: provenance.associations },
  });
  const added = reference.candidate().provenance.facts.filter((f) => f.subjectId === id);
  expect(added.length).toBeGreaterThan(0);
  const unproven = {
    ...extended,
    provenance: { ...provenance, facts: [...provenance.facts, ...added] },
  };
  expect(() => SirDraft.assemble(unproven)).toThrow(/missing provenance/);
  expect(() => SirDraft.assemble(unproven, base)).toThrow(/missing provenance/);
  expect(reference.candidate().snapshotId).not.toBe(snapshotId);
});

it('rejects altered generated facts even on a fully warm generation', async () => {
  const { SirProvenance } = await import('@narys/semantic-model/domain/sir-provenance');
  const reuse = cache();
  const base = build(primary.revision, reuse);
  const original = SirProvenance.deterministic.bind(SirProvenance);
  const writer = vi
    .spyOn(SirProvenance, 'deterministic')
    .mockImplementationOnce((...args) => original(...args).slice(1));
  try {
    expect(() => build(primary.revision, reuse)).toThrow(/differs from the canonical mapping/);
  } finally {
    writer.mockRestore();
  }
  expect(build(primary.revision, reuse).assembly.id).toBe(base.assembly.id);
});

it('invalidates both proof scopes on an ontology change even with identical content blocks', () => {
  const reuse = cache();
  const base = build(primary.revision, reuse).candidate();
  const { snapshotId, provenance, ...body } = base;
  const ontology: Snapshot['ontology'] = { ...body.ontology, modules: ['software', 'backend'] };
  const changed = SirDraft.deterministic(
    {
      ...body,
      ontology,
      provenance: { runs: provenance.runs, associations: provenance.associations },
    },
    reuse.assembly,
  );
  expect(changed.assembly.reusedBlocks).toBeGreaterThan(0);
  expect(changed.integrity.reusedTerms).toBe(0);
  expect(changed.candidate().snapshotId).not.toBe(snapshotId);
  const mixed = SirDraft.assemble({ ...body, ontology, provenance }, base);
  expect(mixed.integrity.reusedSubjects).toBe(0);
  expect(mixed.assembly.id).toBe(changed.assembly.id);
  expect(mixed.candidate().snapshotId).toBe(changed.candidate().snapshotId);
});

it('preserves fixture exclusion when the native input has a matching root and real spans', async () => {
  const base = build().candidate();
  const { snapshotId, ...body } = base;
  const [first, ...rest] = body.provenance.facts;
  const support = first?.supports[0];
  if (!first || !support) throw Error('Expected supported fact');
  const fixture = SirDraft.assemble(
    {
      ...body,
      provenance: {
        ...body.provenance,
        facts: [{ ...first, supports: [{ ...support, basis: 'fixture' }] }, ...rest],
      },
    },
    base,
  );
  expect(fixture.candidate().snapshotId).not.toBe(snapshotId);
  const proof = gates(fixture);
  await expect(
    SirSnapshot.admitNative(fixture, fixture.assembly.id, acquired, ontology, proof),
  ).rejects.toThrow(/Fixture provenance/);
  expect(proof.reproduce).not.toHaveBeenCalled();
});

it('passes graph members once to capable adapters and propagates validation failure', async () => {
  const draft = build();
  const verify = vi.fn(async () => {});
  const verifyGraph = vi.fn((graph: Pick<Snapshot, 'records' | 'associations'>) => {
    expect(graph.records).toBe(draft.candidate().records);
    expect(graph.associations).toBe(draft.candidate().associations);
    return Promise.reject(new Error('Rejected by graph validator'));
  });
  await expect(
    SirSnapshot.admitNative(
      draft,
      draft.assembly.id,
      acquired,
      { verify, verifyGraph },
      gates(draft),
    ),
  ).rejects.toThrow('Rejected by graph validator');
  expect(verifyGraph).toHaveBeenCalledOnce();
  expect(verify).not.toHaveBeenCalled();
});
