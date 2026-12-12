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
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { AuthHandoffFixture } from '../support/auth-handoff-fixture';

const wire = new ScopedProjectionWire();
type Fixture = ReturnType<typeof AuthHandoffFixture.open>;

class AuthorizationFixture {
  private constructor() {}

  public static qualify(this: void, fixture: Fixture, id: string, contextId: string): Fixture {
    const { snapshotId: previous, ...body } = fixture.draft.candidate();
    const scoped = {
      ...body,
      contexts: [
        { kind: 'application-resolution', id: contextId, evidenceIds: [fixture.sourceSpan] },
      ],
      records: body.records.map((record) => (record.id === id ? { ...record, contextId } : record)),
    };
    const snapshotId = CanonicalIdentity.snapshotId(scoped);
    expect(snapshotId).not.toBe(previous);
    const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload({ ...scoped, snapshotId }));
    draft.verifyEvidence(fixture.source, fixture.primary, []);
    return { ...fixture, draft };
  }

  public static async open(
    this: void,
    fixture: Fixture,
    context?: string,
  ): Promise<{
    readonly scene: Extract<ScopedExactScene, { kind: 'graph' }>;
    readonly facts: VerifiedStructureFacts;
    readonly reader: InMemoryStructureFacts;
    readonly control: StructureReadBudget;
    readonly edges: Extract<ScopedExactScene, { kind: 'graph' }>['edges'];
  }> {
    const snapshot = fixture.draft.candidate();
    const request = wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: fixture.operation },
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
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const scene = wire.scene(
      SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
    );
    expect(scene).toEqual(
      wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
    );
    if (scene.kind !== 'graph') throw new Error('Expected the mounted operation graph.');
    return {
      scene,
      facts: facts.value,
      reader,
      control,
      edges: scene.edges.filter(
        (edge) => edge.kind === 'relation' && edge.family === 'authorization',
      ),
    };
  }
}

describe('selected authorization handoffs', () => {
  it('projects separate gated outcomes and opens the assessed call source', async () => {
    const fixture = AuthHandoffFixture.open(true);
    const { scene, facts, reader, control, edges } = await AuthorizationFixture.open(fixture);
    expect(edges).toHaveLength(2);
    const seen = new Set<string>();
    for (const edge of edges) {
      if (edge.kind !== 'relation') throw new Error('Expected authorization relation.');
      expect(edge.contributions).toHaveLength(1);
      const [contribution] = edge.contributions;
      expect(contribution).toMatchObject({
        sourceId: fixture.operation,
        targetId: fixture.target,
        modality: 'possible-implementation',
        scopeRelation: 'outgoing',
        witness: {
          kind: 'qualified',
          recordKind: 'auth_backend_bridge.AuthHandoffAssessment',
          recordId: fixture.claim,
        },
      });
      for (const id of contribution?.qualifierIds ?? [])
        if (fixture.gates.some((gate) => gate === id)) seen.add(id);
      const request = {
        schemaVersion: scene.schemaVersion,
        snapshotId: scene.request.scope.snapshotId,
        sceneId: scene.sceneId,
        selection: { kind: 'edge', id: edge.id },
        section: 'source',
        citation: { kind: 'record', recordId: fixture.claim },
        evidenceId: fixture.sourceSpan,
      } as const;
      const selection = await VerifiedStructureSelection.collect(
        reader,
        facts,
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
      expect(response).toMatchObject({ data: { status: 'verified', location: { startLine: 7 } } });
    }
    expect([...seen].sort()).toEqual([...fixture.gates].sort());
  });

  it('preserves the unresolved assessment without implying a configured grant', async () => {
    const fixture = AuthHandoffFixture.open(false);
    const { scene, edges, facts, reader, control } = await AuthorizationFixture.open(fixture);
    expect(edges).toEqual([]);
    expect(
      scene.disclosures.some(
        ({ reason, related }) =>
          reason === 'unresolved-target' &&
          related?.kind === 'inline' &&
          related.ids.includes(fixture.claim),
      ),
    ).toBe(true);
    const node = scene.nodes.find(
      (entry) => entry.identity === 'primary' && entry.primaryId === fixture.operation,
    );
    if (node === undefined) throw new Error('Missing assessed operation.');
    const request = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'node', id: node.id },
      section: 'source',
      citation: { kind: 'record', recordId: fixture.claim },
      evidenceId: fixture.sourceSpan,
    } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      facts,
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
      data: { status: 'verified', location: { startLine: 7 } },
    });
  });

  it('withholds both scenarios when the selected implementation requires a different context', async () => {
    const fixture = AuthHandoffFixture.open(true);
    const contextId = 'application-authorization';
    if (fixture.binding === undefined) throw new Error('Missing checked authorization binding.');
    const contextual = AuthorizationFixture.qualify(fixture, fixture.binding, contextId);
    const global = await AuthorizationFixture.open(contextual);
    expect(global.edges).toEqual([]);
    expect(global.scene.disclosures).toContainEqual({
      reason: 'context-excluded',
      related: { kind: 'inline', ids: [fixture.operation] },
    });
    const selected = await AuthorizationFixture.open(contextual, contextId);
    expect(selected.edges).toHaveLength(2);
    for (const edge of selected.edges)
      expect(edge).toMatchObject({ contributions: [{ contextIds: [contextId] }] });
  });

  it.each(['condition', 'condition source'])(
    'retains the independent case when the other case requires an unavailable %s',
    async (premise) => {
      const fixture = AuthHandoffFixture.open(true);
      const [allow, deny] = fixture.gates;
      const snapshot = fixture.draft.candidate();
      const condition = snapshot.associations.find(
        ({ kind, sourceId }) =>
          kind === AssociationKinds.Auth.EvaluatesCondition && sourceId === deny,
      )?.targetId;
      if (condition === undefined) throw new Error('Missing denial condition.');
      const requiredEvidence =
        snapshot.records.find((record) => record.id === condition)?.evidenceIds ?? [];
      const source = snapshot.records.find(
        (record) =>
          record.kind === RecordKinds.SourceSpan &&
          requiredEvidence.includes(record.id) &&
          record.startLine === 3,
      );
      if (source === undefined) throw new Error('Missing denial source.');
      const contextual = AuthorizationFixture.qualify(
        fixture,
        premise === 'condition' ? condition : source.id,
        'application-denial',
      );
      const global = await AuthorizationFixture.open(contextual);
      const [edge] = global.edges;
      expect(global.edges).toHaveLength(1);
      expect(edge?.kind === 'relation' && edge.contributions[0]?.qualifierIds).toContain(allow);
      expect(global.scene.disclosures).toContainEqual({
        reason: 'context-excluded',
        related: { kind: 'inline', ids: [fixture.operation] },
      });
      expect(
        (await AuthorizationFixture.open(contextual, 'application-denial')).edges,
      ).toHaveLength(2);
    },
  );
});
