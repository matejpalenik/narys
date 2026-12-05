import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type {
  ProjectionRequest,
  ProjectionScene,
  RouteStep,
} from '../../../../docs/design/projection/contract/generated/model';
import {
  ProjectionScopeError,
  SirProjection,
} from '../../src/feature/semantic-model/application/projection/sir-projection';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { ProjectionWire } from '../../src/feature/semantic-model/infrastructure/serialization/projection-wire';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const docs = new URL('../../../../docs/', import.meta.url);
const golden = new URL('design/projection/golden/', docs);
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(new URL('sir/executable/generated/bank-account.sir.json', docs), 'utf8'),
);
const manifest = JSON.parse(readFileSync(new URL('journey.json', golden), 'utf8')) as {
  readonly scenes: Readonly<Record<string, { readonly file: string }>>;
};

describe('canonical golden projection', () => {
  for (const [name, entry] of Object.entries(manifest.scenes)) {
    it(`derives ${name} from the canonical facts`, () => {
      const expected = JSON.parse(
        readFileSync(new URL(entry.file, golden), 'utf8'),
      ) as ProjectionScene;
      const projection = new SirProjection(snapshot, 'fixture');
      expect(projection.scene(expected.request)).toEqual(expected);
    });
  }
});

describe('canonical recursive projection', () => {
  const overview = JSON.parse(
    readFileSync(
      new URL('design/projection/contract/fixtures/service-capabilities.scene.json', docs),
      'utf8',
    ),
  ) as ProjectionScene;

  it('opens a referenced declaration through its exact compiler binding', () => {
    const extracted = new TypeScriptSirAnalysis()
      .extract({
        origin: { repository: 'sample/reference', revision: 'a'.repeat(40) },
        startedAt: '2026-12-05T00:00:00Z',
        files: [
          {
            path: 'example.ts',
            bytes: Buffer.from(
              'function target() { return 1 } export function caller() { return target() }',
            ),
          },
        ],
      })
      .candidate();
    const binding = extracted.records.find((record) => record.kind === 'TargetBinding');
    const call = extracted.records.find((record) => record.kind === 'CallSite');
    if (binding === undefined || call === undefined)
      throw new Error('Missing compiler binding fixture');
    const request = {
      ...overview.request,
      mode: 'control-flow',
      scope: {
        ...overview.request.scope,
        snapshotId: extracted.snapshotId,
        anchor: { kind: 'record', recordId: binding.callableId },
        lens: 'referenced-target',
        perspective: 'behaviour',
        route: [
          {
            kind: 'referenced-target',
            fromId: call.id,
            toId: binding.callableId,
            supportIds: [binding.id],
          },
        ],
      },
    } satisfies ProjectionRequest;
    const projector = new SirProjection(extracted, 'admitted');
    const result = new ProjectionWire().scene(projector.scene(request));
    const body = extracted.records.find(
      (record) =>
        record.kind === 'Sequence' &&
        record.placement?.kind === 'root' &&
        record.ownerId === binding.callableId,
    );
    if (body === undefined || result.kind !== 'graph') throw new Error('Missing referenced body');
    expect(
      result.nodes.some((node) => node.identity === 'primary' && node.primaryId === body.id),
    ).toBe(true);
    expect(() => projector.scene({ ...request, scope: { ...request.scope, route: [] } })).toThrow(
      ProjectionScopeError,
    );
  });

  function record(kind: string, label?: string) {
    const candidate = snapshot.records.find(
      ({ kind: actual, descriptiveName }) =>
        actual === kind && (label === undefined || descriptiveName === label),
    );
    if (candidate === undefined) throw new Error('Missing pinned test record.');
    return candidate;
  }

  it('distinguishes lexical structure, an operation implementation, and a callable body', () => {
    const sourceModule = record('SourceModule');
    const operation = record('Operation', 'Process bank account');
    const callable = record('Callable', 'execute');
    const implementation = snapshot.associations.find(
      ({ kind, sourceId, targetId }) =>
        kind === 'ImplementedBy' && sourceId === operation.id && targetId === callable.id,
    );
    if (implementation === undefined) throw new Error('Missing implementation witness.');
    const first = overview.request;
    const projector = new SirProjection(snapshot, 'fixture');
    const structure = projector.scene({
      ...first,
      scope: {
        ...first.scope,
        lens: 'structure',
        perspective: 'implementation',
        anchor: { kind: 'record', recordId: sourceModule.id },
      },
    });
    expect(structure).toMatchObject({ kind: 'graph' });
    if (structure.kind !== 'graph') throw new Error('Expected structural placements.');
    expect(
      structure.nodes.some(
        (node) =>
          node.identity === 'primary' &&
          node.recordKind === 'ClassDeclaration' &&
          node.membershipSupportIds.length > 0,
      ),
    ).toBe(true);

    const implementsRequest = {
      ...first,
      scope: {
        ...first.scope,
        lens: 'implementations',
        anchor: { kind: 'record', recordId: operation.id },
      },
    } satisfies ProjectionRequest;
    const implementers = projector.scene(implementsRequest);
    expect(implementers).toMatchObject({ kind: 'graph' });
    if (implementers.kind !== 'graph') throw new Error('Expected implementing callables.');
    const placed = implementers.nodes.find(
      (node) => node.identity === 'primary' && node.primaryId === callable.id,
    );
    if (placed?.identity !== 'primary') throw new Error('Expected the implementing callable.');
    expect(placed.membershipSupportIds).toEqual([implementation.id]);
    expect(
      placed.navigation.some(
        (action) =>
          action.lens === 'body' && 'anchorId' in action && action.anchorId === callable.id,
      ),
    ).toBe(true);
    const step: RouteStep = {
      kind: 'implementations',
      fromId: operation.id,
      toId: callable.id,
      supportIds: [implementation.id],
    };
    const body = {
      ...first,
      mode: 'control-flow',
      scope: {
        ...first.scope,
        lens: 'body',
        perspective: 'behaviour',
        route: [step],
        anchor: { kind: 'record', recordId: callable.id },
      },
    } satisfies ProjectionRequest;
    const executable = projector.scene(body);
    expect(executable.kind).toBe('graph');
    if (executable.kind !== 'graph') throw new Error('Expected executable placements.');
    expect(
      executable.nodes.some(
        (node) =>
          node.identity === 'primary' &&
          node.recordKind === 'Sequence' &&
          node.primaryId !== callable.id,
      ),
    ).toBe(true);
    expect(() =>
      projector.scene({
        ...body,
        scope: { ...body.scope, route: [{ ...step, supportIds: [] }] },
      }),
    ).toThrow(ProjectionScopeError);
  });

  it('retains the parent identity and assigns each exact transition to the visible endpoint level', () => {
    const root = snapshot.records.find(
      (value) =>
        value.kind === 'Sequence' &&
        value.placement?.kind === 'root' &&
        value.ownerId === record('Callable', 'execute').id,
    );
    if (root === undefined) throw new Error('Missing fixture root.');
    const request = {
      ...overview.request,
      mode: 'control-flow',
      detail: 'overview',
      scope: {
        ...overview.request.scope,
        lens: 'behaviour',
        perspective: 'behaviour',
        anchor: { kind: 'record', recordId: root.id },
      },
    } satisfies ProjectionRequest;
    const projector = new SirProjection(snapshot, 'fixture');
    const original = projector.scene(request);
    if (original.kind !== 'graph') throw new Error('Expected collapsed scope.');
    const parent = original.nodes.find((node) => node.identity === 'primary');
    if (parent === undefined) throw new Error('Missing collapsed placement.');
    const scene = projector.scene({ ...request, expandedNodeIds: [parent.id] });
    if (scene.kind !== 'graph') throw new Error('Expected expanded scope.');
    expect(scene.scopeId).toBe(original.scopeId);
    expect(scene.sceneId).not.toBe(original.sceneId);
    expect(scene.nodes.find(({ id }) => id === parent.id)).toMatchObject({
      mode: 'expanded',
      endpointMembers: { kind: 'inline', ids: [root.id] },
    });
    expect(
      scene.nodes.some((node) => node.identity === 'primary' && node.parentNodeId === parent.id),
    ).toBe(true);
    const incident = original.flowInventory?.incident;
    const hidden = scene.flowInventory?.hiddenInternal;
    if (incident?.kind !== 'inline' || hidden?.kind !== 'inline')
      throw new Error('Expected exact transition accounting.');
    expect(
      [
        ...scene.edges.flatMap((edge) => (edge.kind === 'control-flow' ? [edge.transitionId] : [])),
        ...hidden.ids,
      ].sort(),
    ).toEqual([...incident.ids].sort());
    expect(() => projector.scene({ ...request, expandedNodeIds: ['node:forged'] })).toThrow(
      ProjectionScopeError,
    );
  });
});

it('pages oversized membership with a scope-bound authenticated cursor and preserves the full member set', () => {
  const root = snapshot.records.find((record) => record.kind === 'SourceModule');
  if (root === undefined) throw new Error('Missing fixture module.');
  const origin = { repository: 'fixture', revision: 'large-projection' };
  const declared = Array.from({ length: 275 }, (_, index) => {
    const identity = { policy: 'contextual-finding' as const, key: String(index) };
    return {
      ...root,
      id: CanonicalIdentity.recordId<'SourceModule'>(origin, identity),
      descriptiveName: 'Member ' + index,
    };
  });
  const relationships = declared.map(({ id }) => ({
    kind: 'StructuralPart' as const,
    id: CanonicalIdentity.associationId('StructuralPart', root.id, id),
    sourceId: root.id,
    targetId: id,
  }));
  const large = {
    ...snapshot,
    records: [root, ...declared],
    associations: relationships,
    coverage: declared.map(({ id }) => ({
      subjectId: id,
      analysis: 'structure' as const,
      status: 'complete' as const,
      gapIds: [],
    })),
  };
  const original = JSON.parse(
    readFileSync(
      new URL('design/projection/contract/fixtures/service-capabilities.scene.json', docs),
      'utf8',
    ),
  ) as ProjectionScene;
  const request: ProjectionRequest = {
    ...original.request,
    mode: 'membership',
    scope: {
      ...original.request.scope,
      lens: 'structure',
      anchor: { kind: 'record', recordId: root.id },
    },
  };
  const wire = new ProjectionWire();
  const projector = new SirProjection(large, 'fixture', {
    workspaceId: 'private-workspace',
    cursorSecret: 'stable-cursor-test-secret',
  });
  const first = wire.scene(projector.scene(request));
  if (first.kind !== 'member-list' || first.page.nextCursor === undefined)
    throw new Error('Expected a bounded page with a continuation.');
  expect(first.scopeMembers).toMatchObject({ kind: 'manifest', count: 276 });
  expect(first.page.totalKnown).toBe(275);
  expect(first.coverage).toHaveLength(256);
  expect(first.disclosures).toEqual(
    expect.arrayContaining([expect.objectContaining({ reason: 'view-filtered' })]),
  );
  const continuation = { ...request, cursor: first.page.nextCursor };
  const second = wire.scene(projector.scene(continuation));
  if (second.kind !== 'member-list') throw new Error('Expected the final member page.');
  expect(second.scopeId).toBe(first.scopeId);
  expect(second.page.nextCursor).toBeUndefined();
  expect(
    [...first.page.entries, ...second.page.entries].map(({ recordId }) => recordId).toSorted(),
  ).toEqual(declared.map(({ id }) => id).toSorted());
  expect(() => projector.scene({ ...continuation, cursor: continuation.cursor + 'A' })).toThrow(
    ProjectionScopeError,
  );
  expect(() => projector.scene({ ...continuation, detail: 'detailed' })).toThrow(
    ProjectionScopeError,
  );
  expect(() =>
    new SirProjection(large, 'fixture', {
      workspaceId: 'other-workspace',
      cursorSecret: 'stable-cursor-test-secret',
    }).scene(continuation),
  ).toThrow(ProjectionScopeError);
});
