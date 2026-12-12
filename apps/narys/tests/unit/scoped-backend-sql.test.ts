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
import { ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { BackendSqlFixture } from '../support/backend-sql-fixture';

const wire = new ScopedProjectionWire();
type Fixture = ReturnType<typeof BackendSqlFixture.open>;

const declaration = [
  ':apiSave <urn:uuid:d567e551-8b0e-4cd6-8351-683d6eddbc5a> :saveDeclaration .',
  ':saveDeclaration a <urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c> ;',
  '    <urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4> :source-saveCall, :source-storage ;',
  '    <urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080> :saveRef ;',
  '    <urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000> :insertTarget ;',
  '    <urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4> "declared" .',
].join('\n');

class BackendSqlProjectionFixture {
  private constructor() {}

  public static qualify(
    this: void,
    fixture: Fixture,
    ids: ReadonlySet<string>,
    contextId: string,
  ): Fixture {
    const { snapshotId: previous, ...original } = fixture.draft.candidate();
    const body = {
      ...original,
      contexts: [
        {
          kind: 'application-resolution' as const,
          id: contextId,
          evidenceIds: [fixture.id('source-insertSql')],
        },
      ],
      records: original.records.map((record) =>
        ids.has(record.id) ? { ...record, contextId } : record,
      ),
    };
    const snapshotId = CanonicalIdentity.snapshotId(body);
    expect(snapshotId).not.toBe(previous);
    const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload({ ...body, snapshotId }));
    draft.verifyEvidence(fixture.source, fixture.primary, []);
    return { ...fixture, draft };
  }

  public static async operation(
    this: void,
    fixture: Fixture,
    name: string,
    contextId?: string,
  ): Promise<{
    readonly view: Extract<ScopedExactScene, { kind: 'graph' }>;
    readonly facts: VerifiedStructureFacts;
    readonly reader: InMemoryStructureFacts;
    readonly control: StructureReadBudget;
    readonly effects: Extract<ScopedExactScene, { kind: 'graph' }>['edges'];
  }> {
    const snapshot = fixture.draft.candidate();
    const request = wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: fixture.id(name) },
        lens: 'structure',
        perspective: 'architecture',
        context:
          contextId === undefined
            ? { kind: 'contextless' }
            : { kind: 'selected', ids: [contextId] },
        route: [],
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
    const proved = await VerifiedStructureFacts.collect(reader, request, control);
    if (proved.kind !== 'ready') throw new Error(proved.reason);
    const view = wire.scene(
      SirProjection.forScopedRequest(proved.value, request, 'fixture').scene(request),
    );
    const complete = wire.scene(
      SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
    );
    expect(view).toEqual(complete);
    if (view.kind !== 'graph') throw new Error('Expected operations to project as graphs.');
    return {
      facts: proved.value,
      reader,
      control,
      view,
      effects: view.edges.filter((edge) => edge.kind === 'relation' && edge.family === 'effect'),
    };
  }
}

describe('backend SQL writes in the scoped graph', () => {
  it('projects and inspects a possible insertion through the selected Fastify handoff', async () => {
    const fixture = BackendSqlFixture.open('fastify');
    const { id } = fixture;
    const operationId = id('apiPost');
    const { effects, reader, control, view, facts } = await BackendSqlProjectionFixture.operation(
      fixture,
      'apiPost',
    );
    expect(effects).toHaveLength(1);
    const edge = effects[0];
    if (edge?.kind !== 'relation') throw new Error('Missing the witnessed insertion into files.');
    expect(edge.contributions).toHaveLength(1);
    const [contribution] = edge.contributions;
    if (contribution?.witness.kind !== 'qualified') throw new Error('Missing qualified write.');
    expect(contribution).toMatchObject({
      sourceId: operationId,
      targetId: id('filesTable'),
      modality: 'potential-effect',
      scopeRelation: 'outgoing',
      contextIds: [],
      witness: {
        kind: 'qualified',
        recordKind: 'backend_sql_bridge.WriteClaim',
        recordId: id('apiClaim'),
      },
    });
    expect(contribution.qualifierIds).toContain(id('apiGuard'));
    expect(contribution.witness.orderedWitness).toEqual(
      expect.arrayContaining([
        id('apiAccepted'),
        id('apiSave'),
        id('apiHandoff'),
        id('saveCall'),
        id('insertBinding'),
        id('insertEffect'),
        id('writtenTarget'),
      ]),
    );
    const inspection = {
      schemaVersion: view.schemaVersion,
      snapshotId: view.request.scope.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'edge', id: edge.id },
      section: 'source',
      citation: { kind: 'record', recordId: id('apiClaim') },
      evidenceId: id('source-insertSql'),
    } as const;
    const proof = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      inspection,
      control,
    );
    if (proof.kind !== 'ready') throw new Error(proof.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const result = SirInspector.forStructure(proof.value, evidence).inspect(inspection);
    expect(result).toMatchObject({
      section: 'source',
      data: {
        status: 'verified',
        location: { path: 'repository.mjs', startLine: 7 },
      },
    });
    if (result.section !== 'source' || result.data.status !== 'verified')
      throw new Error('Missing verified SQL source.');
    expect(result.data.excerpt).toContain('INSERT INTO files');
  });

  it('withholds writes for the logging application and missing implementation', async () => {
    expect(
      (
        await BackendSqlProjectionFixture.operation(
          BackendSqlFixture.open('fastify'),
          'loggingPost',
        )
      ).effects,
    ).toEqual([]);
    expect(
      (
        await BackendSqlProjectionFixture.operation(
          BackendSqlFixture.open('fastify-unresolved-implementation'),
          'apiPost',
        )
      ).effects,
    ).toEqual([]);
  });

  it('keeps the mounted Flask operations distinct and discloses a withheld table binding', async () => {
    const fixture = BackendSqlFixture.open('flask');
    const api = await BackendSqlProjectionFixture.operation(fixture, 'apiPost');
    const v2 = await BackendSqlProjectionFixture.operation(fixture, 'v2Post');
    expect(api.effects).toMatchObject([
      {
        contributions: [
          { sourceId: fixture.id('apiPost'), witness: { recordId: fixture.id('apiClaim') } },
        ],
      },
    ]);
    expect(v2.effects).toMatchObject([
      {
        contributions: [
          { sourceId: fixture.id('v2Post'), witness: { recordId: fixture.id('v2Claim') } },
        ],
      },
    ]);
    const unresolved = BackendSqlFixture.open('flask-unresolved');
    const { effects, view } = await BackendSqlProjectionFixture.operation(unresolved, 'apiPost');
    expect(effects).toEqual([]);
    expect(view.disclosures).toContainEqual({
      reason: 'unresolved-target',
      related: { kind: 'inline', ids: [unresolved.id('apiClaim')] },
    });
  });

  it('uses the selected implementation alongside a declaration of the same call', async () => {
    const fixture = BackendSqlFixture.open('fastify', (rdf) => `${rdf}\n${declaration}`);
    expect((await BackendSqlProjectionFixture.operation(fixture, 'apiPost')).effects).toMatchObject(
      [{ contributions: [{ witness: { recordId: fixture.id('apiClaim') } }] }],
    );
  });

  it('keeps global writes eligible when only the optional declaration is contextual', async () => {
    const fixture = BackendSqlFixture.open('fastify', (rdf) => `${rdf}\n${declaration}`);
    const input = BackendSqlProjectionFixture.qualify(
      fixture,
      new Set([fixture.id('saveDeclaration')]),
      'application-declaration',
    );
    const { effects, reader, control, view, facts } = await BackendSqlProjectionFixture.operation(
      input,
      'apiPost',
    );
    expect(effects).toMatchObject([
      { contributions: [{ contextIds: [], witness: { recordId: fixture.id('apiClaim') } }] },
    ]);
    const [edge] = effects;
    if (edge === undefined) throw new Error('Missing global write.');
    const request = {
      schemaVersion: view.schemaVersion,
      snapshotId: view.request.scope.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'edge', id: edge.id },
      section: 'source',
      citation: { kind: 'record', recordId: fixture.id('apiClaim') },
      evidenceId: fixture.id('source-insertSql'),
    } as const;
    const selected = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      request,
      control,
    );
    if (selected.kind !== 'ready') throw new Error(selected.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const response = SirInspector.forStructure(selected.value, evidence).inspect(request);
    expect(response).toEqual(
      new SirInspector(input.draft.candidate(), view, evidence).inspect(request),
    );
    expect(response).toMatchObject({ section: 'source', data: { status: 'verified' } });
  });

  it.each(['apiMount', 'postHandlerBinding', 'serviceBinding'])(
    'requires the selected context for %s on the write path',
    async (required) => {
      const fixture = BackendSqlFixture.open('fastify');
      const input = BackendSqlProjectionFixture.qualify(
        fixture,
        new Set([fixture.id(required)]),
        'application-service',
      );
      const global = await BackendSqlProjectionFixture.operation(input, 'apiPost');
      expect(global.effects).toEqual([]);
      expect(global.view.disclosures).toContainEqual({
        reason: 'context-excluded',
        related: { kind: 'inline', ids: [fixture.id('apiPost')] },
      });
      const applicable = await BackendSqlProjectionFixture.operation(
        input,
        'apiPost',
        'application-service',
      );
      expect(applicable.effects).toMatchObject([
        {
          contributions: [{ contextIds: ['application-service'] }],
        },
      ]);
      const [edge] = applicable.effects;
      const witness = edge?.kind === 'relation' ? edge.contributions[0]?.witness : undefined;
      expect(witness?.kind === 'qualified' && witness.orderedWitness).toContain(
        fixture.id(required),
      );
    },
  );

  it('filters optional citations without concealing the eligible write evidence', async () => {
    const fixture = BackendSqlFixture.open(
      'fastify',
      (rdf) =>
        `${rdf}\n:apiClaim <urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4> :source-created .\n`,
    );
    const optional = fixture.id('source-created');
    const input = BackendSqlProjectionFixture.qualify(
      fixture,
      new Set([optional]),
      'application-observation',
    );
    const { effects, reader, control, view, facts } = await BackendSqlProjectionFixture.operation(
      input,
      'apiPost',
    );
    const [edge] = effects;
    if (!edge) throw new Error('Missing global write.');
    const inspection = {
      schemaVersion: view.schemaVersion,
      snapshotId: view.request.scope.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'edge', id: edge.id },
      section: 'evidence',
      citation: { kind: 'record', recordId: fixture.id('apiClaim') },
      page: { offset: 0, limit: 20 },
    } as const;
    const selected = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      inspection,
      control,
    );
    if (selected.kind !== 'ready') throw new Error(selected.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const response = SirInspector.forStructure(selected.value, evidence).inspect(inspection);
    expect(response).toEqual(
      new SirInspector(input.draft.candidate(), view, evidence).inspect(inspection),
    );
    if (response.section !== 'evidence') throw new Error('Missing write citations.');
    const ids = response.page.entries.map(({ id }) => id);
    expect(ids).toContain(fixture.id('source-insertSql'));
    expect(ids).not.toContain(optional);
  });

  it('opens the written target and source of a retained write with unresolved allocation', async () => {
    const fixture = BackendSqlFixture.open('flask-unresolved');
    const { reader, control, view, facts, effects } = await BackendSqlProjectionFixture.operation(
      fixture,
      'apiPost',
    );
    expect(effects).toEqual([]);
    const node = view.nodes.find(
      (node) => node.identity === 'primary' && node.primaryId === fixture.id('apiPost'),
    );
    if (!node) throw new Error('Missing the mounted operation.');
    const common = {
      schemaVersion: view.schemaVersion,
      snapshotId: view.request.scope.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'node', id: node.id },
    } as const;
    const pinned = new PinnedEvidence(
      EvidenceRevisions.create(fixture.primary, []),
      fixture.source,
    );
    const overview = { ...common, section: 'overview' } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      overview,
      control,
    );
    if (selection.kind !== 'ready') throw new Error(selection.reason);
    expect(SirInspector.forStructure(selection.value, pinned).inspect(overview)).toMatchObject({
      data: { unresolvedWrites: [{ claimId: fixture.id('apiClaim'), writtenTarget: 'files' }] },
    });
    const inspection = {
      ...common,
      section: 'source',
      citation: { kind: 'record', recordId: fixture.id('apiClaim') },
      evidenceId: fixture.id('source-insertSql'),
    } as const;
    const verified = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      inspection,
      control,
    );
    if (verified.kind !== 'ready') throw new Error(verified.reason);
    expect(SirInspector.forStructure(verified.value, pinned).inspect(inspection)).toMatchObject({
      section: 'source',
      data: { status: 'verified', location: { path: 'storage.py' } },
    });
  });

  it('requires the applicable source context for the table-binding role', async () => {
    const fixture = BackendSqlFixture.open('fastify');
    const { snapshotId: previous, ...original } = fixture.draft.candidate();
    const claim = original.records.find(({ id }) => id === fixture.id('apiClaim'));
    const contextId = 'application-sql';
    const qualified = new Set<string>(
      claim?.kind === RecordKinds.BackendSqlBridge.WriteClaim
        ? claim.extensions?.[ExtensionFields.BackendSqlBridge.TableBindingEvidence]
        : undefined,
    );
    expect(qualified.size).toBe(2);
    const body = {
      ...original,
      contexts: [
        {
          kind: 'application-resolution' as const,
          id: contextId,
          evidenceIds: [fixture.id('source-insertSql')],
        },
      ],
      records: original.records.map((record) =>
        qualified.has(record.id) ? { ...record, contextId } : record,
      ),
    };
    const snapshotId = CanonicalIdentity.snapshotId(body);
    expect(snapshotId).not.toBe(previous);
    const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload({ ...body, snapshotId }));
    draft.verifyEvidence(fixture.source, fixture.primary, []);
    const input = { ...fixture, draft };
    const global = await BackendSqlProjectionFixture.operation(input, 'apiPost');
    expect(global.effects).toEqual([]);
    expect(global.view.disclosures).toContainEqual({
      reason: 'context-excluded',
      related: { kind: 'inline', ids: [fixture.id('apiPost')] },
    });
    expect(
      (await BackendSqlProjectionFixture.operation(input, 'apiPost', contextId)).effects,
    ).toMatchObject([{ contributions: [{ contextIds: [contextId] }] }]);
  });

  it('finds the same two Flask write claims from the exact table', async () => {
    const fixture = BackendSqlFixture.open('flask');
    const { effects } = await BackendSqlProjectionFixture.operation(fixture, 'filesTable');
    const targetId = fixture.id('filesTable');
    expect(effects).toHaveLength(2);
    for (const mount of ['api', 'v2']) {
      const sourceId = fixture.id(`${mount}Post`);
      const edge = effects.find(
        (edge) =>
          edge.kind === 'relation' &&
          edge.contributions.some((entry) => entry.sourceId === sourceId),
      );
      expect(edge).toMatchObject({
        contributions: [
          {
            sourceId,
            targetId,
            scopeRelation: 'incoming',
            modality: 'potential-effect',
            witness: { recordId: fixture.id(`${mount}Claim`) },
          },
        ],
      });
    }
  });

  it('refuses a same-named table in a different allocation', async () => {
    const fixture = BackendSqlFixture.open('flask', (rdf) => {
      const resolution =
        ':writtenTarget <urn:uuid:77b29894-55ce-49fe-80f3-4f9d0ac253cf> :filesTable .';
      expect(rdf).toContain(resolution);
      return rdf.replace(resolution, resolution.replace(' :filesTable', ' :otherFilesTable'));
    });
    const { effects, view } = await BackendSqlProjectionFixture.operation(fixture, 'apiPost');
    expect(effects).toEqual([]);
    expect(view.disclosures).toContainEqual({
      reason: 'unresolved-target',
      related: { kind: 'inline', ids: [fixture.id('apiClaim')] },
    });
    expect(
      (await BackendSqlProjectionFixture.operation(fixture, 'otherFilesTable')).effects,
    ).toEqual([]);
  });

  it('uses the registered application and allocated database as collapsed placements', async () => {
    const fixture = BackendSqlFixture.open('fastify');
    const from = await BackendSqlProjectionFixture.operation(fixture, 'storageApp');
    const into = await BackendSqlProjectionFixture.operation(fixture, 'database');
    expect(from.effects).toHaveLength(1);
    expect(into.effects).toHaveLength(1);
    const source = from.effects[0];
    const target = into.effects[0];
    if (source?.kind !== 'relation' || target?.kind !== 'relation')
      throw new Error('Missing collapsed write relationships.');
    expect(from.view.nodes.find(({ id }) => id === source.sourceNodeId)).toMatchObject({
      primaryId: fixture.id('storageApp'),
    });
    expect(into.view.nodes.find(({ id }) => id === target.targetNodeId)).toMatchObject({
      primaryId: fixture.id('database'),
    });
    for (const [edge, direction] of [
      [source, 'outgoing'],
      [target, 'incoming'],
    ] as const) {
      expect(edge).toMatchObject({
        derivation: 'aggregated',
        contributions: [
          {
            sourceId: fixture.id('apiPost'),
            targetId: fixture.id('filesTable'),
            scopeRelation: direction,
            witness: { recordId: fixture.id('apiClaim') },
          },
        ],
      });
    }
  });
});
