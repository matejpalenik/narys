import { describe, expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'sample/calls', revision: '7'.repeat(40) };
const bytes = Buffer.from(`
  function target(value: string) { return value; }
  export function caller() { target('first'); target('second'); }
  export function guarded(enabled: boolean) {
    if (enabled) target('allowed');
    else target('alternative');
  }
`);
const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin,
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'example.ts',
        bytes,
      },
    ],
  })
  .candidate();
const sourceModule = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
const caller = snapshot.records.find(
  (row) => row.kind === RecordKinds.Callable && row.callableName === 'caller',
);
const target = snapshot.records.find(
  (row) => row.kind === RecordKinds.Callable && row.callableName === 'target',
);
if (sourceModule === undefined || caller === undefined || target === undefined)
  throw new Error('Missing fixture module and declared callables.');
const calls = snapshot.records.filter(
  (row) => row.kind === RecordKinds.CallSite && row.callerId === caller.id,
);
const wire = new ScopedProjectionWire();
const request = wire.request({
  schemaVersion: pins.version,
  scope: {
    snapshotId: snapshot.snapshotId,
    anchor: { kind: 'record', recordId: sourceModule.id },
    lens: 'structure',
    perspective: 'implementation',
    context: { kind: 'contextless' },
    route: [],
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
  detail: 'overview',
  mode: 'architecture',
  expandedNodeIds: [],
  budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
});

describe('scoped invocation relationships', () => {
  it('retains the complete ordered contribution set behind a bounded graph preview', () => {
    const calls = Array.from({ length: 140 }, (_, index) => `target(${index});`).join('\n');
    const input = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt: '2026-12-05T00:00:00Z',
        files: [
          {
            path: 'example.ts',
            bytes: Buffer.from(
              `function target(value: number) { return value; }\nexport function repeated() {\n${calls}\n}`,
            ),
          },
        ],
      })
      .candidate();
    const selected = wire.request({
      ...request,
      scope: { ...request.scope, snapshotId: input.snapshotId },
    });
    const projector = SirProjection.forScopedRequest(input, selected, 'fixture');
    const result = wire.scene(projector.scene(selected));
    if (result.kind !== 'graph')
      throw new Error('Expected the graph with bounded relationship previews.');
    const edge = result.edges.find(
      (candidate) => candidate.kind === 'relation' && candidate.family === 'invocation',
    );
    if (edge?.kind !== 'relation') throw new Error('Missing grouped invocation.');
    expect(edge.derivation).toBe('aggregated');
    expect(edge.contributions).toHaveLength(8);
    expect(result.relationshipExtents).toEqual([{ edgeId: edge.id, totalKnown: 140 }]);
    const complete = projector.contributions(edge.id);
    expect(complete).toHaveLength(140);
    expect(new Set(complete?.map(({ id }) => id)).size).toBe(140);
    expect(complete?.slice(0, 8).map(({ contribution }) => contribution)).toEqual(
      edge.contributions,
    );
  });

  it('groups distinct declared calls by their visible owners and keeps both actual endpoint pairs', async () => {
    const control = new StructureReadBudget({
      statements: 100,
      items: 3000,
      rows: 3000,
      bytes: 2_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const projection = SirProjection.forScopedRequest(facts.value, request, 'fixture');
    const bounded = wire.scene(projection.scene(request));
    const full = wire.scene(
      SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
    );
    expect(bounded).toEqual(full);
    if (bounded.kind !== 'graph') throw new Error('Expected the architecture graph.');
    const edges = bounded.edges.filter(
      (edge) => edge.kind === 'relation' && edge.family === 'invocation',
    );
    expect(edges).toHaveLength(3);
    const group = edges.find(
      (edge) => edge.kind === 'relation' && edge.derivation === 'aggregated',
    );
    if (group?.kind !== 'relation') throw new Error('Missing grouped invocation.');
    expect(group.derivation).toBe('aggregated');
    expect(
      group.contributions.map(({ sourceId, targetId, modality }) => [sourceId, targetId, modality]),
    ).toEqual(calls.map(({ id }) => [id, target.id, 'declared-target']).toSorted());
    expect(
      group.contributions.every(
        ({ witness }) => witness.kind === 'binding' && witness.level === 'declared',
      ),
    ).toBe(true);
    expect(bounded.nodes.find(({ id }) => id === group.sourceNodeId)).toMatchObject({
      primaryId: caller.id,
    });
    const guarded = edges.filter(
      (edge) => edge.kind === 'relation' && edge.derivation === 'derived',
    );
    expect(guarded).toHaveLength(2);
    expect(
      guarded.flatMap((edge) =>
        edge.kind === 'relation' ? edge.contributions.map(({ qualifierIds }) => qualifierIds) : [],
      )[0],
    ).not.toEqual(
      guarded.flatMap((edge) =>
        edge.kind === 'relation' ? edge.contributions.map(({ qualifierIds }) => qualifierIds) : [],
      )[1],
    );

    const first = calls.find(({ id }) => id === group.contributions[0]?.sourceId);
    const evidenceId = first?.evidenceIds[0];
    if (first === undefined || evidenceId === undefined)
      throw new Error('Missing call site evidence.');
    const inspection = {
      schemaVersion: request.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: bounded.sceneId,
      selection: { kind: 'edge', id: group.id },
      section: 'source',
      citation: { kind: 'record', recordId: first.id },
      evidenceId,
    } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      facts.value,
      bounded,
      inspection,
      control,
    );
    if (selection.kind !== 'ready') throw new Error(selection.reason);
    const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
      read: () => bytes,
    });
    const result = SirInspector.forStructure(selection.value, evidence, (set) =>
      projection.members(set),
    ).inspect(inspection);
    if (result.section !== 'source' || result.data.status !== 'verified')
      throw new Error('Expected exact invocation source evidence.');
    expect(result.data.excerpt).toMatch(/target\('(first|second)'\)/u);
  });
});
