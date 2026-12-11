import type { ScopedExactScene } from '@narys/projection/scoped-model';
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
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { NextComponentFixture } from '../support/next-component-fixture';

const wire = new ScopedProjectionWire();
type Fixture = ReturnType<typeof NextComponentFixture.open>;

class NextComponentProjectionFixture {
  private constructor() {}

  public static async page(
    this: void,
    fixture: Fixture,
    contextId?: string,
  ): Promise<{
    readonly scene: Extract<ScopedExactScene, { kind: 'graph' }>;
    readonly proof: VerifiedStructureFacts;
    readonly control: StructureReadBudget;
    readonly reader: InMemoryStructureFacts;
    readonly edges: Extract<ScopedExactScene, { kind: 'graph' }>['edges'];
  }> {
    const snapshot = fixture.draft.candidate();
    const request = wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: fixture.id('page-module') },
        lens: 'structure',
        perspective: 'architecture',
        route: [],
        context:
          contextId === undefined
            ? { kind: 'contextless' }
            : { kind: 'selected', ids: [contextId] },
        policyDigest: pins.policyDigest,
        policyVersion: pins.version,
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
    const proof = await VerifiedStructureFacts.collect(reader, request, control);
    if (proof.kind !== 'ready') throw new Error(proof.reason);
    const scene = wire.scene(
      SirProjection.forScopedRequest(proof.value, request, 'fixture').scene(request),
    );
    expect(scene).toEqual(
      wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
    );
    if (scene.kind !== 'graph') throw new Error('Expected the page graph.');
    return {
      scene,
      proof: proof.value,
      control,
      reader,
      edges: scene.edges.filter(
        (edge) => edge.kind === 'relation' && edge.family === 'framework-reference',
      ),
    };
  }
}

describe('Next.js component use projection', () => {
  it('links the written page occurrence to its checked client module and pinned JSX', async () => {
    const fixture = NextComponentFixture.open(true);
    const { scene, proof, control, reader, edges } =
      await NextComponentProjectionFixture.page(fixture);
    expect(edges).toMatchObject([
      {
        contributions: [
          {
            sourceId: fixture.id('page-module'),
            targetId: fixture.id('panel-module'),
            modality: 'static-relation',
            scopeRelation: 'outgoing',
            witness: {
              kind: 'qualified',
              recordKind: 'nextjs_app_router.ComponentUse',
              recordId: fixture.id('panel-use'),
            },
          },
        ],
      },
    ]);
    const [edge] = edges;
    if (edge === undefined) throw new Error('Missing component relationship.');
    const request = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge', id: edge.id },
      section: 'source',
      citation: { kind: 'record', recordId: fixture.id('panel-use') },
      evidenceId: fixture.id('panel-use-span'),
    } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      proof,
      scene,
      request,
      control,
    );
    if (selection.kind !== 'ready') throw new Error(selection.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const response = SirInspector.forStructure(selection.value, evidence).inspect(request);
    expect(response).toEqual(
      new SirInspector(fixture.draft.candidate(), scene, evidence).inspect(request),
    );
    expect(response).toMatchObject({
      section: 'source',
      data: {
        status: 'verified',
        location: { path: 'src/app/page.tsx', startLine: 4 },
      },
    });
    if (response.section !== 'source' || response.data.status !== 'verified')
      throw new Error('Missing JSX.');
    expect(response.data.excerpt).toContain('<StatusPanel initialLabel="ready" />');
  });

  it('withholds the component edge when only the ordinary module resolution is known', async () => {
    const fixture = NextComponentFixture.open(false);
    const { scene, edges, proof, control, reader } =
      await NextComponentProjectionFixture.page(fixture);
    expect(edges).toEqual([]);
    expect(scene.disclosures).toContainEqual({
      reason: 'unresolved-target',
      related: { kind: 'inline', ids: [fixture.id('panel-use')] },
    });
    const node = scene.nodes.find(
      (entry) => entry.identity === 'primary' && entry.primaryId === fixture.id('page-module'),
    );
    if (node === undefined) throw new Error('Missing source module.');
    const request = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'node', id: node.id },
      section: 'source',
      citation: { kind: 'record', recordId: fixture.id('panel-use') },
      evidenceId: fixture.id('panel-use-span'),
    } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      proof,
      scene,
      request,
      control,
    );
    if (selection.kind !== 'ready') throw new Error(selection.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    expect(SirInspector.forStructure(selection.value, evidence).inspect(request)).toMatchObject({
      data: { status: 'verified', location: { path: 'src/app/page.tsx', startLine: 4 } },
    });
  });

  it.each(['entry-directive-span', 'panel-import-span'])(
    'requires the selected context for %s',
    async (premise) => {
      const fixture = NextComponentFixture.open(true);
      const { snapshotId: previous, ...body } = fixture.draft.candidate();
      const citation = fixture.id(premise);
      const contextId = 'application-client';
      const qualified = {
        ...body,
        contexts: [{ kind: 'application-resolution', id: contextId, evidenceIds: [citation] }],
        records: body.records.map((record) =>
          record.id === citation ? { ...record, contextId } : record,
        ),
      };
      const snapshotId = CanonicalIdentity.snapshotId(qualified);
      expect(snapshotId).not.toBe(previous);
      const draft = SirDraft.reconstruct(
        new SirSnapshotSchema().payload({
          ...qualified,
          snapshotId,
        }),
      );
      draft.verifyEvidence(fixture.source, fixture.primary, []);
      const input = { ...fixture, draft };
      const global = await NextComponentProjectionFixture.page(input);
      expect(global.edges).toEqual([]);
      expect(global.scene.disclosures).toContainEqual({
        reason: 'context-excluded',
        related: { kind: 'inline', ids: [fixture.id('page-module')] },
      });
      expect((await NextComponentProjectionFixture.page(input, contextId)).edges).toMatchObject([
        { contributions: [{ contextIds: [contextId] }] },
      ]);
    },
  );
});
