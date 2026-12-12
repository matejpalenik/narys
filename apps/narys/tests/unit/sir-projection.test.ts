import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ProjectionRequest, ProjectionScene, RouteStep } from '@narys/projection/model';
import { SirInspector } from '@narys/projection/inspector';
import { ProjectionScopeError, SirProjection } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { ProjectionWire } from '@narys/projection/wire';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const journey = new URL(import.meta.resolve('@narys/projection/fixtures/golden-journey.json'));
const serviceCapabilities = new URL(
  import.meta.resolve('@narys/projection/fixtures/contract/service-capabilities.scene.json'),
);
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);
const manifest = JSON.parse(readFileSync(journey, 'utf8')) as {
  readonly scenes: Readonly<Record<string, { readonly file: string }>>;
};

describe('canonical golden projection', () => {
  for (const [name, entry] of Object.entries(manifest.scenes)) {
    it(`derives ${name} from the canonical facts`, () => {
      const expected = JSON.parse(
        readFileSync(new URL(entry.file, journey), 'utf8'),
      ) as ProjectionScene;
      const projection = new SirProjection(snapshot, 'fixture');
      expect(projection.scene(expected.request)).toEqual(expected);
    });
  }
});

describe('canonical recursive projection', () => {
  const overview = JSON.parse(readFileSync(serviceCapabilities, 'utf8')) as ProjectionScene;

  it.each(['architecture', 'membership'] as const)(
    'matches the complete engine for bounded module %s',
    async (mode) => {
      const root = snapshot.records.find((entry) => entry.kind === RecordKinds.SourceModule);
      if (root === undefined) throw new Error('Missing fixture module.');
      const request: ProjectionRequest = {
        ...overview.request,
        mode,
        scope: {
          ...overview.request.scope,
          anchor: { kind: 'record', recordId: root.id },
          lens: 'structure',
          perspective: 'implementation',
          route: [],
        },
        expandedNodeIds: [],
      };
      const budget = new StructureReadBudget({
        statements: 40,
        rows: 1024,
        bytes: 2_000_000,
        items: 4096,
        timeoutMs: 3000,
      });
      const selection = await VerifiedStructureFacts.collect(
        new InMemoryStructureFacts(snapshot, budget),
        request,
        budget,
      );
      if (selection.kind !== 'ready') throw new Error(selection.reason);
      expect(selection.value.facts.records.length).toBeLessThan(snapshot.records.length);
      const scoped = SirProjection.forStructure(selection.value, 'fixture');
      expect(scoped.scene(request)).toEqual(new SirProjection(snapshot, 'fixture').scene(request));
      expect(() => scoped.scene({ ...request, detail: 'detailed' })).toThrow(ProjectionScopeError);
    },
  );

  it('refuses module membership when the first row cannot fit the reader budget', async () => {
    const root = snapshot.records.find((entry) => entry.kind === RecordKinds.SourceModule);
    if (root === undefined) throw new Error('Missing fixture module.');
    const request: ProjectionRequest = {
      ...overview.request,
      mode: 'membership',
      scope: {
        ...overview.request.scope,
        anchor: { kind: 'record', recordId: root.id },
        lens: 'structure',
        perspective: 'implementation',
        route: [],
      },
      expandedNodeIds: [],
    };
    const budget = new StructureReadBudget({
      statements: 40,
      rows: 0,
      bytes: 2_000_000,
      items: 4096,
      timeoutMs: 3000,
    });
    await expect(
      VerifiedStructureFacts.collect(new InMemoryStructureFacts(snapshot, budget), request, budget),
    ).resolves.toEqual({ kind: 'failed', reason: 'reader-limit' });
  });

  it('emits identical scoped coverage for equivalent canonical gap orders', async () => {
    const root = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const coverage = snapshot.coverage.find(({ gapIds }) => gapIds.length > 1);
    const knownDeclaration = snapshot.associations.find(
      ({ sourceId, kind }) => sourceId === root?.id && kind === AssociationKinds.Declares,
    );
    const support = snapshot.provenance.associations.find(
      ({ associationId }) => associationId === knownDeclaration?.id,
    );
    if (root === undefined || coverage === undefined || support === undefined)
      throw new Error('Missing fixture definition or coverage.');
    const association = {
      kind: AssociationKinds.Declares,
      id: CanonicalIdentity.associationId('Declares', root.id, coverage.subjectId),
      sourceId: root.id,
      targetId: coverage.subjectId,
    } as const;
    const { snapshotId: originalId, ...fixture } = snapshot;
    const body = {
      ...fixture,
      associations: [...fixture.associations, association],
      provenance: {
        ...fixture.provenance,
        associations: [
          ...fixture.provenance.associations,
          { ...support, associationId: association.id },
        ],
      },
    };
    const snapshotId = CanonicalIdentity.snapshotId(body);
    expect(snapshotId).not.toBe(originalId);
    const project = async (reversed: boolean) => {
      const input = SirDraft.reconstruct(
        new SirSnapshotSchema().payload({
          ...body,
          snapshotId,
          coverage: reversed
            ? body.coverage.toReversed().map((entry) => ({
                ...entry,
                gapIds: entry.gapIds.toReversed(),
              }))
            : body.coverage,
        }),
      ).candidate();
      const request: ProjectionRequest = {
        ...overview.request,
        mode: 'membership',
        scope: {
          ...overview.request.scope,
          snapshotId,
          anchor: { kind: 'record', recordId: root.id },
          lens: 'structure',
          perspective: 'implementation',
          route: [],
        },
        expandedNodeIds: [],
      };
      const budget = new StructureReadBudget({
        statements: 40,
        rows: 1024,
        bytes: 2_000_000,
        items: 4096,
        timeoutMs: 3000,
      });
      const selection = await VerifiedStructureFacts.collect(
        new InMemoryStructureFacts(input, budget),
        request,
        budget,
      );
      if (selection.kind !== 'ready') throw new Error(selection.reason);
      return new ProjectionWire().scene(
        SirProjection.forStructure(selection.value, 'fixture').scene(request),
      );
    };
    const [normal, reordered] = await Promise.all([project(false), project(true)]);
    expect(normal.coverage.find(({ gapIds }) => gapIds.length > 1)?.gapIds).toEqual(
      coverage.gapIds,
    );
    expect(JSON.stringify(reordered)).toBe(JSON.stringify(normal));
  });

  it('keeps behavior groups and exact call targets reachable from a focused branch', () => {
    const bytes = Buffer.from(
      [
        'function rank() { return [1, 2]; }',
        'function choose() { return 1; }',
        'function log() {}',
        'export function pick(active: boolean) {',
        '  if (active) {',
        '    rank();',
        '    choose();',
        '  } else {',
        '    log();',
        '  }',
        '}',
      ].join('\n'),
    );
    const path = 'example.ts';
    const origin = { repository: 'sample:summary-navigation', revision: 'a'.repeat(40) };
    const startedAt = '2026-12-05T00:00:00.000Z';
    const source = {
      read: (_origin: typeof origin, filename: string) => (filename === path ? bytes : undefined),
    };
    const structure = new TypeScriptSirAnalysis()
      .extract({ origin, startedAt, files: [{ path, bytes }] })
      .candidate();
    const region = {
      path,
      kind: 'region',
      range: { kind: 'columns', startLine: 5, startColumn: 15, endLine: 8, endColumn: 3 },
    };
    const rank = { path, kind: 'invocation', range: { kind: 'lines', startLine: 6, endLine: 6 } };
    const choose = { path, kind: 'invocation', range: { kind: 'lines', startLine: 7, endLine: 7 } };
    const identity = {
      runId: 'offline/group',
      federationSha256: structure.ontology.federationSha256,
    };
    const payload = CanonicalIdentity.jsonBytes({
      ...identity,
      version: 'narys-semantic-findings/v1',
      ontologySelection: [],
      findings: [
        {
          id: 'selection',
          kind: 'behavior-group',
          basis: 'inferred',
          name: 'Select a candidate',
          purpose: 'Order candidates and choose one.',
          region,
          members: [rank, choose],
          evidence: [rank, choose].map(({ path, range }) => ({ path, range })),
        },
        {
          id: 'meaning',
          kind: 'interpretation',
          basis: 'inferred',
          subject: { kind: 'source', anchor: choose },
          description: 'Choose a candidate.',
          evidence: [{ path, range: choose.range }],
        },
      ],
    });
    const result = new SemanticBindingService({
      origin,
      structure,
      source,
      producer: {
        id: 'local-group',
        producer: 'local-source-probe',
        producerVersion: '1',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(payload),
      },
    }).bind(SemanticFindingsContract.decode(payload, identity));
    expect(result.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
    const admitted = new SirSnapshotSchema().payload(result.draft.candidate());
    const group = admitted.records.find((row) => row.kind === RecordKinds.BehaviorGroup);
    const decision = admitted.records.find((row) => row.kind === RecordKinds.Decision);
    const occurrence = admitted.records.find(
      (row) =>
        row.kind === RecordKinds.CallSite && row.semanticDescription === 'Choose a candidate.',
    );
    const callable = admitted.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'choose',
    );
    if (!group || !decision || occurrence?.kind !== RecordKinds.CallSite || !callable)
      throw new Error('Missing bound source records');
    const wire = new ProjectionWire();
    const projector = new SirProjection(admitted, 'admitted');
    const request = {
      ...overview.request,
      mode: 'control-flow',
      detail: 'detailed',
      scope: {
        ...overview.request.scope,
        snapshotId: admitted.snapshotId,
        anchor: { kind: 'record', recordId: decision.id },
        lens: 'behaviour',
        perspective: 'behaviour',
        route: [],
      },
    } satisfies ProjectionRequest;
    const scene = wire.scene(projector.scene(request));
    if (scene.kind !== 'graph') throw new Error('Missing focused branch graph');
    const branch = scene.nodes.find(
      (node) => node.identity === 'primary' && node.primaryId === group.regionId,
    );
    const other = scene.nodes.find(
      (node) =>
        node.identity === 'primary' &&
        node.recordKind === RecordKinds.BranchRegion &&
        node.primaryId !== group.regionId,
    );
    if (!branch || !other) throw new Error('Missing branch placements');
    const summary = branch.navigation.find(
      (action) => action.kind === 'open-focus' && action.lens === 'summary',
    );
    expect(summary).toMatchObject({ anchorId: group.id, perspective: 'behaviour' });
    const limited = wire.scene(
      projector.scene({ ...request, budget: { maxPrimary: 1, maxNodes: 1, maxEdges: 1 } }),
    );
    if (limited.kind !== 'member-list') throw new Error('Missing budget fallback');
    expect(
      limited.page.entries.find(({ recordId }) => recordId === group.regionId)?.navigation,
    ).toContainEqual(summary);

    const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const inspector = new SirInspector(admitted, scene, evidence);
    const binding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: admitted.snapshotId,
      sceneId: scene.sceneId,
    } as const;
    const citation = { kind: 'record', recordId: group.id } as const;
    const selected = { ...binding, selection: { kind: 'node', id: branch.id } } as const;
    const page = { offset: 0, limit: 64 };
    const claim = inspector.inspect({ ...selected, section: 'assertions', page });
    expect(
      claim.section === 'assertions' &&
        claim.page.entries.some(
          (fact) =>
            fact.kind === 'fact' &&
            fact.subjectId === group.id &&
            fact.object.value === 'Order candidates and choose one.',
        ),
    ).toBe(true);
    const [groupEvidence] = group.evidenceIds;
    if (groupEvidence === undefined) throw new Error('Missing source for the group');
    expect(
      inspector.inspect({
        ...selected,
        section: 'source',
        citation,
        evidenceId: groupEvidence,
      }),
    ).toMatchObject({ data: { status: 'verified' } });
    expect(() =>
      inspector.inspect({
        ...selected,
        selection: { kind: 'node', id: other.id },
        section: 'evidence',
        citation,
        page,
      }),
    ).toThrow(/absent from the selection/i);

    const members = wire.scene(
      projector.scene({
        ...request,
        mode: 'membership',
        detail: 'overview',
        scope: {
          ...request.scope,
          anchor: { kind: 'record', recordId: group.id },
          lens: 'summary',
        },
      }),
    );
    if (members.kind !== 'member-list') throw new Error('Missing group members');
    expect(members.page.entries.map(({ recordId }) => recordId).toSorted()).toEqual(
      group.memberIds.toSorted(),
    );
    const chosen = members.page.entries.find(({ recordId }) => recordId === occurrence.id);
    const reference = chosen?.navigation.find(
      (action) => action.kind === 'follow-reference' && action.targetId === callable.id,
    );
    expect(reference).toMatchObject({ supportIds: occurrence.applicableBindingIds });
    const branchBody = wire.scene(
      projector.scene({
        ...request,
        scope: { ...request.scope, anchor: { kind: 'record', recordId: group.regionId } },
      }),
    );
    if (branchBody.kind !== 'graph') throw new Error('Missing branch body');
    expect(
      branchBody.nodes.find(
        (node) => node.identity === 'primary' && node.primaryId === occurrence.id,
      )?.navigation,
    ).toContainEqual(reference);
    const interpretation = new SirInspector(admitted, members, evidence).inspect({
      ...binding,
      sceneId: members.sceneId,
      selection: { kind: 'member', id: occurrence.id },
      section: 'assertions',
      page,
    });
    expect(
      interpretation.section === 'assertions' &&
        interpretation.page.entries.some(
          (fact) =>
            fact.kind === 'fact' &&
            fact.subjectId === occurrence.id &&
            fact.object.value === 'Choose a candidate.',
        ),
    ).toBe(true);
  });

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
    const binding = extracted.records.find((record) => record.kind === RecordKinds.TargetBinding);
    const call = extracted.records.find((record) => record.kind === RecordKinds.CallSite);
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
        record.kind === RecordKinds.Sequence &&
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
        kind === AssociationKinds.ImplementedBy &&
        sourceId === operation.id &&
        targetId === callable.id,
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
          node.recordKind === RecordKinds.ClassDeclaration &&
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
          node.recordKind === RecordKinds.Sequence &&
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
        value.kind === RecordKinds.Sequence &&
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
  const root = snapshot.records.find((record) => record.kind === RecordKinds.SourceModule);
  if (root === undefined) throw new Error('Missing fixture module.');
  const origin = { repository: 'fixture', revision: 'large-projection' };
  const declared = Array.from({ length: 275 }, (_, index) => {
    const identity = { policy: 'contextual-finding' as const, key: String(index) };
    return {
      ...root,
      id: CanonicalIdentity.recordId<typeof RecordKinds.SourceModule>(origin, identity),
      descriptiveName: 'Member ' + index,
    };
  });
  const relationships = declared.map(({ id }) => ({
    kind: AssociationKinds.StructuralPart,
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
  const original = JSON.parse(readFileSync(serviceCapabilities, 'utf8')) as ProjectionScene;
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
