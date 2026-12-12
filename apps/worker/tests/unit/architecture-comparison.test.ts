import type { RecordId } from '@narys/semantic-model';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  ArchitectureComparison,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirRevisionDeclarations } from '../../src/feature/semantic-model/domain/sir-revision-declarations';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const repository = 'fixture/architecture-revisions';
const baselineOrigin = { repository, revision: '1'.repeat(40) };
const targetOrigin = { repository, revision: '2'.repeat(40) };

class ArchitectureComparisonFixture {
  private constructor() {}

  public static record(this: void, origin: typeof baselineOrigin, key: string): RecordId {
    return CanonicalIdentity.recordId(origin, { policy: 'logical-boundary', key });
  }

  public static one(
    this: void,
    origin: typeof baselineOrigin,
    label: string,
    path: string,
    changed = false,
  ): ArchitectureRevision['subjects'][number] {
    return {
      id: ArchitectureComparisonFixture.record(origin, label),
      kind: RecordKinds.Component,
      label,
      anchor: { path, symbol: label, rule: 'source-anchored-role' as const },
      shape: CanonicalIdentity.sha256(label),
      source: CanonicalIdentity.sha256(changed ? label + ' changed bytes' : label),
      evidenceIds: [ArchitectureComparisonFixture.record(origin, label + ':evidence')],
    };
  }
}

const site = ArchitectureComparisonFixture.one(baselineOrigin, 'Site', 'src/site.ts');
const moved = ArchitectureComparisonFixture.one(targetOrigin, 'Site', 'src/web.ts', true);
const removed = ArchitectureComparisonFixture.one(baselineOrigin, 'Queue', 'src/queue.ts');
const added = ArchitectureComparisonFixture.one(targetOrigin, 'Cache', 'src/cache.ts');
const uncertain = ArchitectureComparisonFixture.one(targetOrigin, 'Store', 'src/store.ts');
const another = { ...moved, id: ArchitectureComparisonFixture.record(targetOrigin, 'second Site') };
const leaf = ArchitectureComparisonFixture.one(baselineOrigin, 'Jobs', 'src/jobs.ts');
const targetLeaf = ArchitectureComparisonFixture.one(targetOrigin, 'Jobs', 'src/jobs.ts');
const unrelated = ArchitectureComparisonFixture.one(targetOrigin, 'Formatter', 'src/formatter.ts');
const beforeRelation = {
  id: CanonicalIdentity.associationId('DependsOn', site.id, leaf.id),
  kind: AssociationKinds.DependsOn,
  sourceId: site.id,
  targetId: leaf.id,
  evidenceIds: site.evidenceIds,
};
const baseline: ArchitectureRevision = {
  snapshotId: CanonicalIdentity.snapshotId('baseline'),
  repository,
  revision: baselineOrigin.revision,
  compatibility: 'verified-fixture-v1',
  scopeId: ArchitectureComparisonFixture.record(baselineOrigin, 'source scope'),
  subjects: [site, leaf, removed],
  relationships: [beforeRelation],
  completeKinds: [],
  completePredicates: [],
};
const target: ArchitectureRevision = {
  snapshotId: CanonicalIdentity.snapshotId('target'),
  repository,
  revision: targetOrigin.revision,
  compatibility: baseline.compatibility,
  scopeId: ArchitectureComparisonFixture.record(targetOrigin, 'source scope'),
  subjects: [added, unrelated, moved, targetLeaf],
  relationships: [],
  completeKinds: [RecordKinds.Component],
  completePredicates: [AssociationKinds.DependsOn],
};
const purpose = { kind: 'branch-landing', integrationId: 'landing/source-change' } as const;
const movedPath = {
  before: 'src/site.ts',
  after: 'src/web.ts',
  evidence: 'verified Git rename from the compared revisions',
};

describe('evidence-bearing architecture comparison', () => {
  it('distinguishes structural, source-only, and unassessed changes in checked revision fixtures', () => {
    const before = [
      'export interface Contract { id: string; }',
      'export class Handler { load() { return 73; } }',
      'export function untouched() { return 73; }',
      'export function format() { return true; }',
      'export function changed() { return 73; }',
      'export function helper() { return 73; }',
    ].join('\n');
    const after = before
      .replace('load() { return 73; }', 'load() { return 73; } save() { return true; }')
      .replace('format() { return true; }', 'format() {\n  return true;\n}')
      .replace('changed() { return 73; }', 'changed() { return helper(); }');
    const revision = (origin: typeof baselineOrigin, commands: string, extra: string) => {
      const source = new Map([
        ['src/api.ts', Buffer.from(commands)],
        [
          extra,
          Buffer.from(
            origin === baselineOrigin
              ? 'export function readLegacyQueue() { return 73; }'
              : 'export function readNewCache() { return 19; }',
          ),
        ],
      ]);
      const snapshot = new TypeScriptSirAnalysis()
        .extract({
          origin,
          startedAt: '2026-12-05T00:00:00.000Z',
          files: [...source].map(([path, bytes]) => ({ path, bytes })),
        })
        .candidate();
      const { snapshotId: previous, ...body } = snapshot;
      // The fixture declares the entire two-file inventory and examines both modules.
      const checkedInventory = {
        ...body,
        coverage: [
          ...body.coverage.filter(
            ({ subjectId, analysis }) =>
              subjectId !== body.sourceRevisionId || analysis !== 'structure',
          ),
          {
            subjectId: body.sourceRevisionId,
            analysis: 'structure',
            status: 'complete',
            gapIds: [],
          },
        ],
      };
      const snapshotId = CanonicalIdentity.snapshotId(checkedInventory);
      expect(snapshotId).not.toBe(previous);
      const draft = SirDraft.reconstruct(
        new SirSnapshotSchema().payload({ ...checkedInventory, snapshotId }),
      );
      draft.verifyEvidence({ read: (_origin, path) => source.get(path) }, origin, []);
      const architecture = SirRevisionDeclarations.collect(draft.candidate(), source).architecture;
      if (!architecture) throw new Error('Missing architecture comparison input.');
      return architecture;
    };
    const left = revision(baselineOrigin, before, 'src/removed.ts');
    const right = revision(targetOrigin, after, 'src/added.ts');
    const compared = ArchitectureComparison.compare(left, right, purpose);
    expect(compared).toMatchObject({
      baseline: left.snapshotId,
      target: right.snapshotId,
      outcome: 'compared',
    });
    const changes = (label: string) =>
      compared.subjectChanges.filter(
        (entry) =>
          ('before' in entry && entry.before?.label === label) ||
          ('after' in entry && entry.after?.label === label),
      );
    expect(changes('Handler')).toMatchObject([{ kind: 'modified' }]);
    expect(changes('Contract')).toMatchObject([{ kind: 'unchanged' }]);
    expect(changes('untouched')).toMatchObject([{ kind: 'unchanged' }]);
    expect(changes('format')).toMatchObject([{ kind: 'source-only' }]);
    expect(changes('changed')).toMatchObject([{ kind: 'source-only' }]);
    expect(changes('src/removed.ts')).toMatchObject([
      { kind: 'removed', assessedAt: right.scopeId },
    ]);
    expect(changes('src/added.ts')).toMatchObject([{ kind: 'added', assessedAt: left.scopeId }]);
    const retiredModule = left.subjects.find(({ label }) => label === 'src/removed.ts');
    const addedModule = right.subjects.find(({ label }) => label === 'src/added.ts');
    const retiredDeclaration = left.relationships.find(
      ({ kind, sourceId }) => kind === AssociationKinds.Declares && sourceId === retiredModule?.id,
    );
    const addedDeclaration = right.relationships.find(
      ({ kind, sourceId }) => kind === AssociationKinds.Declares && sourceId === addedModule?.id,
    );
    if (retiredDeclaration === undefined || addedDeclaration === undefined)
      throw new Error('Missing fixture declarations.');
    expect(compared.relationshipChanges).toContainEqual({
      kind: 'removed',
      before: retiredDeclaration,
      assessedAt: right.scopeId,
    });
    expect(compared.relationshipChanges).toContainEqual({
      kind: 'added',
      after: addedDeclaration,
      assessedAt: left.scopeId,
    });
    const partial = ArchitectureComparison.compare(left, { ...right, completeKinds: [] }, purpose);
    expect(partial.relationshipChanges).toContainEqual({
      kind: 'undetermined',
      before: retiredDeclaration,
      reason: 'insufficient-evidence',
    });
    expect(changes('save')).toMatchObject([
      { kind: 'undetermined', reason: 'insufficient-coverage' },
    ]);
    const save = right.subjects.find(({ label }) => label === 'save');
    expect(
      compared.relationshipChanges.find(
        (entry) =>
          'after' in entry &&
          entry.after?.kind === AssociationKinds.StructuralPart &&
          entry.after.targetId === save?.id,
      ),
    ).toMatchObject({ kind: 'undetermined' });
    expect(
      ArchitectureComparison.compare(
        { ...left, subjects: left.subjects.toReversed() },
        { ...right, relationships: right.relationships.toReversed() },
        purpose,
      ),
    ).toEqual(compared);
  });

  it('does not use a context-qualified declaration owner in a contextless correspondence', () => {
    const path = 'commands.ts';
    const bytes = Buffer.from('export function caller() { return 73; }');
    const snapshot = new TypeScriptSirAnalysis()
      .extract({
        origin: baselineOrigin,
        startedAt: '2026-12-05T00:00:00.000Z',
        files: [{ path, bytes }],
      })
      .candidate();
    const declaration = snapshot.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'caller',
    );
    const ownership = snapshot.associations.find(
      ({ kind, targetId }) => kind === AssociationKinds.Declares && targetId === declaration?.id,
    );
    if (!declaration || !ownership) throw new Error('Missing compiler declaration owner.');
    const contextId = 'application-only';
    const { snapshotId: previous, ...body } = snapshot;
    const qualified = {
      ...body,
      contexts: [
        {
          id: contextId,
          kind: 'application-resolution' as const,
          evidenceIds: declaration.evidenceIds,
        },
      ],
      provenance: {
        ...body.provenance,
        associations: body.provenance.associations.map((assertion) =>
          assertion.associationId !== ownership.id
            ? assertion
            : {
                ...assertion,
                supports: assertion.supports.map((support) => ({ ...support, contextId })),
              },
        ),
      },
    };
    const snapshotId = CanonicalIdentity.snapshotId(qualified);
    expect(snapshotId).not.toBe(previous);
    const draft = SirDraft.reconstruct(
      new SirSnapshotSchema().payload({ ...qualified, snapshotId }),
    );
    draft.verifyEvidence({ read: () => bytes }, baselineOrigin, []);
    const input = SirRevisionDeclarations.collect(draft.candidate(), new Map([[path, bytes]]));
    expect(input.records).toEqual([]);
    expect(input.architecture?.relationships.some(({ id }) => id === ownership.id)).toBe(false);
    expect(input.architecture?.subjects.find(({ id }) => id === declaration.id)?.anchor?.rule).toBe(
      'source-anchored-role',
    );
  });

  it('refuses oversized comparison input before reading subjects or deriving moves', () => {
    let subjectReads = 0;
    const subjects = new Proxy(
      Array.from({ length: 20_001 }, () => site),
      {
        get(values, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) subjectReads++;
          const value: unknown = Reflect.get(values, key, receiver);
          return value;
        },
      },
    );
    const sourceInventory = { digest: 'pinned-inventory', entries: [] };
    const result = ArchitectureComparison.compare(
      { ...baseline, subjects, sourceInventory },
      { ...target, sourceInventory },
      purpose,
    );
    expect(result).toMatchObject({
      outcome: 'work-limited',
      subjectChanges: [],
      relationshipChanges: [],
    });
    expect(subjectReads).toBe(0);
  });

  it('uses the callable declaration span regardless of supplementary evidence order', () => {
    const path = 'reader.ts';
    const bytes = Buffer.from('/* Čtení */\nexport class Reader { read(): number { return 73; } }');
    const build = (origin: typeof baselineOrigin) =>
      new TypeScriptSirAnalysis()
        .extract({
          origin,
          startedAt: '2026-12-05T00:00:00.000Z',
          files: [{ path, bytes }],
        })
        .candidate();
    const input = build(targetOrigin);
    const callable = input.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'read',
    );
    const unit = input.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const primary = callable?.evidenceIds[0];
    const supplementary = unit?.evidenceIds[0];
    const support = input.provenance.facts.find(
      ({ subjectId, object }) => subjectId === callable?.id && object.value === primary,
    );
    if (
      callable === undefined ||
      primary === undefined ||
      supplementary === undefined ||
      support === undefined
    )
      throw new Error('Missing compiler declaration evidence.');
    const enrich = (evidenceIds: readonly (typeof primary)[]) => {
      const { snapshotId: before, ...body } = input;
      const snapshot = {
        ...body,
        records: body.records.map((record) =>
          record.id === callable.id ? { ...record, evidenceIds } : record,
        ),
        provenance: {
          ...body.provenance,
          facts: [
            ...body.provenance.facts,
            { ...support, object: { ...support.object, value: supplementary } },
          ],
        },
      };
      const snapshotId = CanonicalIdentity.snapshotId(snapshot);
      expect(snapshotId).not.toBe(before);
      const draft = SirDraft.reconstruct(
        new SirSnapshotSchema().payload({ ...snapshot, snapshotId }),
      );
      draft.verifyEvidence({ read: () => bytes }, targetOrigin, []);
      return draft.candidate();
    };
    const observe = (snapshot: typeof input) => {
      const projection = SirRevisionDeclarations.collect(
        snapshot,
        new Map([[path, bytes]]),
      ).architecture;
      if (projection === undefined) throw new Error('Missing architecture descriptors.');
      return projection;
    };
    const before = observe(build(baselineOrigin));
    const first = ArchitectureComparison.compare(
      before,
      observe(enrich([primary, supplementary])),
      purpose,
    );
    const second = ArchitectureComparison.compare(
      before,
      observe(enrich([supplementary, primary])),
      purpose,
    );
    expect(second).toEqual(first);
    expect(
      first.subjectChanges.find((item) => 'after' in item && item.after?.label === 'read'),
    ).toMatchObject({ kind: 'unchanged', correspondence: { rule: 'declaration' } });
  });

  it('establishes a move only for a unique unchanged blob absent at the opposite path', () => {
    const bytes = Buffer.from('export function entry() { return 73; }');
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    const observed = (origin: typeof baselineOrigin, path: string, copied = false) => {
      const snapshot = new TypeScriptSirAnalysis()
        .extract({
          origin,
          startedAt: '2026-12-05T00:00:00.000Z',
          files: [{ path, bytes }],
        })
        .candidate();
      const original = { path, mode: '100644' as const, objectId: blob };
      const entries = copied ? [original, { ...original, path: 'example-copy.ts' }] : [original];
      const result = SirRevisionDeclarations.collect(snapshot, new Map([[path, bytes]]), {
        digest: CanonicalIdentity.sha256(origin.revision),
        entries,
      }).architecture;
      if (result === undefined) throw new Error('Missing admitted architecture descriptors.');
      return result;
    };
    const before = observed(baselineOrigin, 'old.ts');
    const after = observed(targetOrigin, 'new.ts');
    const change = ArchitectureComparison.compare(before, after, purpose).subjectChanges;
    expect(
      change.find((item) => 'before' in item && item.before?.kind === RecordKinds.SourceModule),
    ).toMatchObject({
      kind: 'relocated',
      correspondence: { rule: 'verified-path-move', move: { before: 'old.ts', after: 'new.ts' } },
    });
    const copied = ArchitectureComparison.compare(
      before,
      observed(targetOrigin, 'new.ts', true),
      purpose,
    );
    expect(copied.subjectChanges.every((item) => item.kind !== 'relocated')).toBe(true);
  });

  it('preserves canonical declarations across a modeled return type change and new class member', () => {
    const previous = 'export class Reader { read(): number { return 1; } }';
    const current = 'export class Reader { read(): string { return "1"; } close(): void {} }';
    const observed = (origin: typeof baselineOrigin, text: string) => {
      const path = 'reader.ts';
      const bytes = Buffer.from(text);
      const snapshot = new TypeScriptSirAnalysis()
        .extract({ origin, startedAt: '2026-12-05T00:00:00.000Z', files: [{ path, bytes }] })
        .candidate();
      const result = SirRevisionDeclarations.collect(
        snapshot,
        new Map([[path, bytes]]),
      ).architecture;
      if (result === undefined) throw new Error('Missing admitted architecture descriptors.');
      return result;
    };
    const result = ArchitectureComparison.compare(
      observed(baselineOrigin, previous),
      observed(targetOrigin, current),
      purpose,
    );
    expect(
      result.subjectChanges.find((change) => 'before' in change && change.before?.label === 'read'),
    ).toMatchObject({
      kind: 'modified',
      after: { label: 'read' },
    });
    expect(
      result.subjectChanges.find(
        (change) => 'before' in change && change.before?.label === 'Reader',
      ),
    ).toMatchObject({
      kind: 'modified',
      after: { label: 'Reader' },
    });
  });

  it('pins source-only changes, verified moves and differently assessed absence', () => {
    const result = ArchitectureComparison.compare(baseline, target, purpose, [movedPath]);
    expect(result).toMatchObject({
      outcome: 'compared',
      baseline: baseline.snapshotId,
      target: target.snapshotId,
      purpose,
      relationshipChanges: [
        {
          kind: 'removed',
          before: beforeRelation,
          assessedAt: target.scopeId,
        },
      ],
    });
    expect(result.subjectChanges).toContainEqual({
      kind: 'source-only',
      before: site,
      after: moved,
      correspondence: { rule: 'verified-path-move', move: movedPath },
    });
    expect(result.subjectChanges).toContainEqual({
      kind: 'removed',
      before: removed,
      assessedAt: target.scopeId,
    });
    expect(result.subjectChanges).toContainEqual({
      kind: 'undetermined',
      after: added,
      reason: 'insufficient-coverage',
    });
    expect(result.subjectChanges).toContainEqual({
      kind: 'unchanged',
      before: leaf,
      after: targetLeaf,
      correspondence: { rule: 'source-anchored-role' },
    });
    expect(
      ArchitectureComparison.compare(
        { ...baseline, subjects: baseline.subjects.toReversed() },
        { ...target, subjects: target.subjects.toReversed() },
        purpose,
        [movedPath],
      ),
    ).toEqual(result);
    expect(
      ArchitectureComparison.compare(
        baseline,
        target,
        {
          ...purpose,
          kind: 'pull-request-contribution',
        },
        [movedPath],
      ).pairId,
    ).not.toBe(result.pairId);
    expect(ArchitectureComparison.compare(target, baseline, purpose).pairId).not.toBe(
      ArchitectureComparison.compare(baseline, target, purpose).pairId,
    );
  });

  it('keeps competing records and incompatible inputs explicit', () => {
    const ambiguous = ArchitectureComparison.compare(
      baseline,
      { ...target, subjects: [moved, another, uncertain] },
      purpose,
      [movedPath],
    );
    const competition = ambiguous.subjectChanges.find(
      (change) => change.kind === 'undetermined' && change.reason === 'ambiguous-correspondence',
    );
    if (competition?.kind !== 'undetermined' || competition.reason !== 'ambiguous-correspondence')
      throw new Error('Missing competing correspondence claims.');
    expect(competition.before).toEqual(site);
    expect(new Set(competition.candidates)).toEqual(new Set([moved, another]));
    expect(
      ArchitectureComparison.compare(
        baseline,
        { ...target, compatibility: 'incompatible' },
        purpose,
      ),
    ).toMatchObject({
      outcome: 'incompatible',
      subjectChanges: [],
      relationshipChanges: [],
    });
  });
});
