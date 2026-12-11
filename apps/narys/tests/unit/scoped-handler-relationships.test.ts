import type { ScopedExactScene } from '@narys/projection/scoped-model';
import type { SnapshotId } from '@narys/semantic-model';
import { describe, expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import type { ProjectionInspectionRequest } from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { EventBindingFixture } from '../support/event-binding-fixture';
import { WorkImplementationFixture } from '../support/work-implementation-fixture';

const wire = new ScopedProjectionWire();
type Fixture =
  ReturnType<typeof EventBindingFixture.open> | ReturnType<typeof WorkImplementationFixture.open>;

class HandlerFixture {
  private constructor() {}

  public static async open(
    this: void,
    fixture: Fixture,
    recordId: string,
    context?: string,
  ): Promise<{
    readonly scene: Extract<ScopedExactScene, { kind: 'graph' }>;
    readonly inspect: (
      request: ProjectionInspectionRequest,
    ) => Promise<ReturnType<SirInspector['inspect']>>;
    readonly binding: {
      readonly schemaVersion: ScopedExactScene['schemaVersion'];
      readonly snapshotId: SnapshotId;
      readonly sceneId: ScopedExactScene['sceneId'];
    };
  }> {
    const snapshot = fixture.draft.candidate();
    const request = wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId },
        lens: 'structure',
        perspective: 'architecture',
        route: [],
        context: context ? { kind: 'selected', ids: [context] } : { kind: 'contextless' },
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      detail: 'overview',
      mode: 'architecture',
      expandedNodeIds: [],
      budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
    });
    const control = new StructureReadBudget({
      statements: 120,
      rows: 5000,
      items: 20000,
      bytes: 5_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, control);
    const collected = await VerifiedStructureFacts.collect(reader, request, control);
    if (collected.kind !== 'ready') throw new Error(collected.reason);
    const facts = collected.value;
    const scene = wire.scene(
      SirProjection.forScopedRequest(facts, request, 'fixture').scene(request),
    );
    expect(scene).toEqual(
      wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
    );
    if (scene.kind !== 'graph') throw new Error('Expected the checked handler graph.');
    const pinned = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const complete = new SirInspector(snapshot, scene, pinned);
    async function inspect(request: ProjectionInspectionRequest) {
      const selection = await VerifiedStructureSelection.collect(
        reader,
        facts,
        scene,
        request,
        control,
      );
      if (selection.kind !== 'ready') throw new Error(selection.reason);
      const result = SirInspector.forStructure(selection.value, pinned).inspect(request);
      expect(result).toEqual(complete.inspect(request));
      return result;
    }
    return {
      scene,
      inspect,
      binding: {
        schemaVersion: scene.schemaVersion,
        snapshotId: snapshot.snapshotId,
        sceneId: scene.sceneId,
      },
    };
  }
}

describe('configured browser events', () => {
  it('retains the submit action and registration target at both levels and opens the source', async () => {
    const fixture = EventBindingFixture.open(true);
    const action = fixture.id('submit');
    for (const [anchor, derivation] of [
      ['submit', 'derived'],
      ['frontend', 'aggregated'],
    ] as const) {
      const { scene, inspect, binding } = await HandlerFixture.open(fixture, fixture.id(anchor));
      const edge = scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'event-binding',
      );
      expect(edge).toMatchObject({
        derivation,
        contributions: [
          {
            sourceId: action,
            targetId: fixture.id('handler'),
            scopeRelation: 'outgoing',
            modality: 'configured',
            witness: {
              kind: 'qualified',
              recordKind: 'frontend.EventHandlerBinding',
              recordId: fixture.id('binding'),
            },
          },
        ],
      });
      if (edge?.kind !== 'relation') throw new Error('Missing configured event.');
      const witness = edge.contributions[0]?.witness;
      expect(witness?.kind === 'qualified' && witness.orderedWitness).toContain(fixture.id('form'));
      const source = await inspect({
        ...binding,
        section: 'source',
        selection: { kind: 'edge', id: edge.id },
        citation: { kind: 'record', recordId: fixture.id('binding') },
        evidenceId: fixture.id('binding-span'),
      });
      expect(source).toMatchObject({
        section: 'source',
        data: { status: 'verified', location: { path: 'setup.mjs', startLine: 3 } },
      });
      if (source.section !== 'source' || source.data.status !== 'verified')
        throw new Error('Missing listener source.');
      expect(source.data.excerpt).toContain('addEventListener("submit", handleSetupSubmit)');
    }
  });

  it('discloses a written listener when the callable binding is withheld', async () => {
    const fixture = EventBindingFixture.open(false);
    const { scene } = await HandlerFixture.open(fixture, fixture.id('submit'));
    expect(
      scene.edges.some((edge) => edge.kind === 'relation' && edge.family === 'event-binding'),
    ).toBe(false);
    expect(
      scene.disclosures.some(
        ({ reason, related }) =>
          reason === 'unresolved-target' &&
          related?.kind === 'inline' &&
          related.ids.includes(fixture.id('binding')),
      ),
    ).toBe(true);
  });

  it.each(['binding-span', 'button-span'] as const)(
    'requires the %s context and carries it to source inspection',
    async (span) => {
      const context = 'browser-action';
      const fixture = EventBindingFixture.open(true, context, span);
      const anchor = fixture.id('submit');
      const global = await HandlerFixture.open(fixture, anchor);
      expect(
        global.scene.edges.some(
          (edge) => edge.kind === 'relation' && edge.family === 'event-binding',
        ),
      ).toBe(false);
      expect(global.scene.disclosures).toContainEqual({
        reason: 'context-excluded',
        related: { kind: 'inline', ids: [anchor] },
      });
      const selected = await HandlerFixture.open(fixture, anchor, context);
      const edge = selected.scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'event-binding',
      );
      if (edge?.kind !== 'relation') throw new Error('Missing context-qualified listener.');
      expect(edge.contributions).toHaveLength(1);
      const [interaction] = edge.contributions;
      expect(interaction?.contextIds).toEqual([context]);
      const witness = interaction?.witness;
      expect(witness?.kind === 'qualified' && witness.orderedWitness).toContain(fixture.id(span));
      await expect(
        selected.inspect({
          ...selected.binding,
          section: 'source',
          selection: { kind: 'edge', id: edge.id },
          citation: {
            kind: 'record',
            recordId: fixture.id(span === 'button-span' ? 'button' : 'binding'),
          },
          evidenceId: fixture.id(span),
        }),
      ).resolves.toMatchObject({ data: { status: 'verified' } });
    },
  );
});

describe('configured work implementations', () => {
  it.each(['callable', 'operation'] as const)(
    'shows the witnessed incoming relation to the %s',
    async (kind) => {
      const fixture = WorkImplementationFixture.open(true);
      const { scene, inspect, binding } = await HandlerFixture.open(fixture, fixture[kind]);
      const association = kind === 'callable' ? fixture.callableLink : fixture.operationLink;
      const edge = scene.edges.find(
        (candidate) =>
          candidate.kind === 'relation' &&
          candidate.contributions.some(
            ({ witness }) =>
              witness.kind === 'association' && witness.associationId === association,
          ),
      );
      expect(edge).toMatchObject({
        derivation: 'direct',
        family: 'implementation',
        contributions: [
          {
            sourceId: kind === 'callable' ? fixture.handler : fixture.define,
            targetId: fixture[kind],
            scopeRelation: 'incoming',
            modality: 'static-relation',
          },
        ],
      });
      if (edge === undefined) throw new Error('Missing configured work implementation.');
      const common = { ...binding, selection: { kind: 'edge', id: edge.id } } as const;
      const page = { offset: 0, limit: 20 };
      const assertions = await inspect({ ...common, section: 'assertions', page });
      const entry =
        assertions.section === 'assertions'
          ? assertions.page.entries.find(
              (row) => row.kind === 'association' && row.association.id === association,
            )
          : undefined;
      if (entry === undefined) throw new Error('Missing checked association.');
      const supports = await inspect({
        ...common,
        section: 'supports',
        page,
        assertionId: entry.id,
      });
      const support = supports.section === 'supports' ? supports.page.entries[0] : undefined;
      if (support === undefined) throw new Error('Missing association evidence.');
      expect(
        await inspect({
          ...common,
          section: 'source',
          citation: { kind: 'support', assertionId: entry.id, supportId: support.id },
          evidenceId: fixture.registration,
        }),
      ).toMatchObject({
        section: 'source',
        data: { status: 'verified', location: { path: 'src/rebuild.ts', startLine: 2 } },
      });
    },
  );

  it('does not infer an implementation from similarly named work and callables', async () => {
    const fixture = WorkImplementationFixture.open(false);
    const { scene } = await HandlerFixture.open(fixture, fixture.callable);
    expect(
      scene.edges.some((edge) => edge.kind === 'relation' && edge.family === 'implementation'),
    ).toBe(false);
  });

  it.each(['handler', 'association-source'] as const)(
    'requires the selected context for %s',
    async (scope) => {
      const context = 'application-work';
      const fixture = WorkImplementationFixture.open(true, { id: context, scope });
      const global = await HandlerFixture.open(fixture, fixture.callable);
      expect(
        global.scene.edges.some(
          (edge) => edge.kind === 'relation' && edge.family === 'implementation',
        ),
      ).toBe(false);
      expect(global.scene.disclosures).toContainEqual({
        reason: 'context-excluded',
        related: { kind: 'inline', ids: [fixture.callable] },
      });
      const selected = await HandlerFixture.open(fixture, fixture.callable, context);
      expect(
        selected.scene.edges.filter(
          (edge) => edge.kind === 'relation' && edge.family === 'implementation',
        ),
      ).toMatchObject([{ contributions: [{ contextIds: [context] }] }]);
    },
  );

  it('keeps global work support available and refuses a context-specific alternate source', async () => {
    const context = 'application-work';
    const fixture = WorkImplementationFixture.open(true, {
      id: context,
      scope: 'alternate-association-source',
    });
    const global = await HandlerFixture.open(fixture, fixture.callable);
    const selected = await HandlerFixture.open(fixture, fixture.callable, context);
    const supports = async (result: typeof global) => {
      const edge = result.scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'implementation',
      );
      if (edge === undefined) throw new Error('Missing checked work implementation.');
      const selection = { kind: 'edge', id: edge.id } as const;
      const page = { offset: 0, limit: 20 };
      const assertions = await result.inspect({
        ...result.binding,
        selection,
        section: 'assertions',
        page,
      });
      const assertion =
        assertions.section === 'assertions' &&
        assertions.page.entries.find(
          (entry) => entry.kind === 'association' && entry.association.id === fixture.callableLink,
        );
      if (!assertion) throw new Error('Missing work association.');
      const pageOfSupports = await result.inspect({
        ...result.binding,
        selection,
        section: 'supports',
        page,
        assertionId: assertion.id,
      });
      if (pageOfSupports.section !== 'supports') throw new Error('Missing work supports.');
      return { selection, assertion, supports: pageOfSupports.page.entries };
    };
    const globalProof = await supports(global);
    const selectedProof = await supports(selected);
    expect(globalProof.assertion.supportCount).toBe(1);
    expect(selectedProof.assertion.supportCount).toBe(2);
    const alternate = selectedProof.supports.find(
      ({ id }) => !globalProof.supports.some((entry) => entry.id === id),
    );
    if (alternate === undefined) throw new Error('Missing selected-context support.');
    const citation = {
      kind: 'support',
      supportId: alternate.id,
      assertionId: selectedProof.assertion.id,
    } as const;
    const source = { section: 'source', citation, evidenceId: fixture.linkEvidence } as const;
    await expect(
      global.inspect({ ...global.binding, selection: globalProof.selection, ...source }),
    ).rejects.toThrow('invalid-selection');
    await expect(
      selected.inspect({ ...selected.binding, selection: selectedProof.selection, ...source }),
    ).resolves.toMatchObject({ data: { status: 'verified' } });
  });
});
