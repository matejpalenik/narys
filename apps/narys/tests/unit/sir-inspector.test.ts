import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectionScene } from '@narys/projection/model';
import type { InspectorRequest, InspectorResponse } from '@narys/projection/inspector-model';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { SirProjection } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const journey = new URL(import.meta.resolve('@narys/projection/fixtures/golden-journey.json'));
const cases = new URL(import.meta.resolve('@narys/projection/fixtures/inspector-cases.json'));
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);
const input = JSON.parse(readFileSync(cases, 'utf8')) as Readonly<
  Record<string, { readonly request: InspectorRequest; readonly response: InspectorResponse }>
>;
const manifest = JSON.parse(readFileSync(journey, 'utf8')) as {
  readonly scenes: Readonly<Record<string, { readonly file: string }>>;
};
const sceneById = new Map(
  Object.values(manifest.scenes).map(({ file }) => {
    const scene = JSON.parse(readFileSync(new URL(file, journey), 'utf8')) as ProjectionScene;
    return [scene.sceneId, scene];
  }),
);
const origin = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
if (origin?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture origin');
const sourceOrigin = {
  repository: origin.repositoryIdentifier,
  revision: origin.revisionIdentifier,
};
const sourceFile = new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts'));
const wire = new ProjectionWire();

describe('selection-bound inspector', () => {
  it('orders member roles independently of validated canonical record order', async () => {
    const root = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const role = snapshot.records.find(
      ({ descriptiveName }) => descriptiveName === 'Application service responsibility',
    );
    const other = snapshot.records.find(
      ({ descriptiveName }) => descriptiveName === 'Persistence responsibility',
    );
    const base = [...sceneById.values()].find((scene) => scene.request.mode === 'architecture');
    if (
      root === undefined ||
      role?.kind !== RecordKinds.SemanticRoleClaim ||
      other?.kind !== RecordKinds.SemanticRoleClaim ||
      base === undefined
    )
      throw new Error('Missing fixture roles or scope.');
    const identity = { ...role.identity, key: role.identity.key + ':second-role' };
    const additionalRole = {
      ...role,
      identity,
      id: CanonicalIdentity.recordId<typeof RecordKinds.SemanticRoleClaim>(sourceOrigin, identity),
      roleIri: other.roleIri,
    };
    const provenance = snapshot.provenance.facts.filter(({ subjectId }) => subjectId === role.id);
    const { snapshotId: previous, ...original } = snapshot;
    const body = {
      ...original,
      records: [...original.records, additionalRole],
      provenance: {
        ...original.provenance,
        facts: [
          ...original.provenance.facts,
          ...provenance.map((fact) => ({
            ...fact,
            subjectId: additionalRole.id,
            object:
              fact.object.value === role.roleIri
                ? { ...fact.object, value: additionalRole.roleIri }
                : fact.object,
          })),
        ],
      },
    };
    const snapshotId = CanonicalIdentity.snapshotId(body);
    expect(snapshotId).not.toBe(previous);
    const request = wire.projectionRequest({
      ...base.request,
      mode: 'membership',
      expandedNodeIds: [],
      scope: {
        ...base.request.scope,
        snapshotId,
        anchor: { kind: 'record', recordId: root.id },
        lens: 'structure',
        perspective: 'implementation',
        route: [],
      },
    });
    const overview = async (records: typeof body.records) => {
      const input = SirDraft.reconstruct(
        new SirSnapshotSchema().payload({ ...body, records, snapshotId }),
      ).candidate();
      const budget = new StructureReadBudget({
        statements: 40,
        rows: 1024,
        bytes: 2_000_000,
        items: 4096,
        timeoutMs: 3000,
      });
      const reader = new InMemoryStructureFacts(input, budget);
      const result = await VerifiedStructureFacts.collect(reader, request, budget);
      if (result.kind !== 'ready') throw new Error(result.reason);
      const page = wire.scene(SirProjection.forStructure(result.value, 'fixture').scene(request));
      const binding = wire.inspectorRequest({
        schemaVersion: request.schemaVersion,
        snapshotId,
        sceneId: page.sceneId,
        selection: { kind: 'member', id: role.subjectId },
        section: 'overview',
      });
      const selection = await VerifiedStructureSelection.collect(
        reader,
        result.value,
        page,
        binding,
        budget,
      );
      if (selection.kind !== 'ready') throw new Error(selection.reason);
      const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), {
        read: () => undefined,
      });
      const answer = SirInspector.forStructure(selection.value, evidence).inspect(binding);
      if (answer.section !== 'overview') throw new Error('Expected the member overview.');
      return answer;
    };
    const [originalOrder, reversed] = await Promise.all([
      overview(body.records),
      overview(body.records.toReversed()),
    ]);
    expect(originalOrder.data.roles).toHaveLength(2);
    expect(reversed).toEqual(originalOrder);
  });

  it('resolves a scoped module membership assertion to its pinned source', async () => {
    const root = snapshot.records.find((record) => record.kind === RecordKinds.SourceModule);
    const base = [...sceneById.values()].find((scene) => scene.request.mode === 'architecture');
    if (root === undefined || base === undefined) throw new Error('Missing fixture anchor.');
    const projection = {
      ...base.request,
      expandedNodeIds: [],
      scope: {
        ...base.request.scope,
        anchor: { kind: 'record', recordId: root.id },
        lens: 'structure',
        perspective: 'implementation',
        route: [],
      },
    } as const;
    const budget = new StructureReadBudget({
      statements: 40,
      rows: 1024,
      bytes: 2_000_000,
      items: 4096,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, budget);
    const facts = await VerifiedStructureFacts.collect(reader, projection, budget);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const scene = wire.scene(SirProjection.forStructure(facts.value, 'fixture').scene(projection));
    if (scene.kind !== 'graph') throw new Error('Expected a structure graph.');
    const placement = scene.nodes.find(
      (node) => node.identity === 'primary' && node.label === 'BankAccountApplicationService',
    );
    if (placement?.identity !== 'primary') throw new Error('Missing class placement.');
    const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), {
      read: () => readFileSync(sourceFile),
    });
    const complete = new SirInspector(snapshot, scene, evidence);
    const binding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: projection.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'node', id: placement.id },
    } as const;
    const page = { offset: 0, limit: 64 };
    const assertions = complete.inspect({ ...binding, section: 'assertions', page });
    if (assertions.section !== 'assertions') throw new Error('Expected assertions.');
    const membership = assertions.page.entries.find(
      (entry) =>
        entry.kind === 'association' && entry.association.kind === AssociationKinds.Declares,
    );
    if (membership?.kind !== 'association') throw new Error('Missing membership assertion.');
    expect(placement.membershipSupportIds).toContain(membership.association.id);
    const supports = complete.inspect({
      ...binding,
      section: 'supports',
      page,
      assertionId: membership.id,
    });
    if (supports.section !== 'supports') throw new Error('Expected membership support.');
    const support = supports.page.entries[0];
    if (support === undefined) throw new Error('Missing membership support.');
    const citation = {
      kind: 'support',
      assertionId: membership.id,
      supportId: support.id,
    } as const;
    const locations = complete.inspect({ ...binding, section: 'evidence', page, citation });
    if (locations.section !== 'evidence') throw new Error('Expected evidence locations.');
    const location = locations.page.entries[0];
    if (location === undefined) throw new Error('Missing a pinned location.');
    const request = { ...binding, section: 'source', citation, evidenceId: location.id } as const;
    const selected = await VerifiedStructureSelection.collect(
      reader,
      facts.value,
      scene,
      request,
      budget,
    );
    if (selected.kind !== 'ready') throw new Error(selected.reason);
    const inspected = SirInspector.forStructure(selected.value, evidence).inspect(request);
    expect(inspected).toEqual(complete.inspect(request));
    if (inspected.section !== 'source' || inspected.data.status !== 'verified')
      throw new Error('Expected verified source.');
    expect(inspected.data.excerpt).toContain('BankAccountApplicationService');

    const records = vi.spyOn(reader, 'records');
    const evidenceRequest = {
      ...binding,
      section: 'evidence',
      page: { offset: 0, limit: 1 },
      citation,
    } as const;
    const proof = await VerifiedStructureSelection.collect(
      reader,
      facts.value,
      scene,
      evidenceRequest,
      budget,
    );
    if (proof.kind !== 'ready') throw new Error(proof.reason);
    const spans = new Set<string>(
      snapshot.records.filter(({ kind }) => kind === RecordKinds.SourceSpan).map(({ id }) => id),
    );
    expect(records.mock.calls.flatMap(([ids]) => ids.filter((id) => spans.has(id)))).toEqual([
      location.id,
    ]);
    expect(SirInspector.forStructure(proof.value, evidence).inspect(evidenceRequest)).toEqual(
      complete.inspect(evidenceRequest),
    );
  });

  for (const [name, { request, response }] of Object.entries(input)) {
    it(`derives ${name} from the projected scene and pinned facts`, () => {
      const expectation = sceneById.get(request.sceneId);
      if (expectation === undefined) throw new Error('Missing pinned scene');
      const scene = wire.scene(new SirProjection(snapshot, 'fixture').scene(expectation.request));
      const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), {
        read: () => readFileSync(sourceFile),
      });
      const inspector = new SirInspector(snapshot, scene, evidence);
      expect(wire.inspection(inspector.inspect(request))).toEqual(response);
    });
  }

  it('rejects an unrelated span before opening source', () => {
    const example = input['claim-source'];
    if (example?.request.section !== 'source') throw new Error('Missing source case');
    const { request } = example;
    const scene = sceneById.get(request.sceneId);
    const unrelated = snapshot.records.find(
      (record) => record.kind === RecordKinds.SourceSpan && record.id !== request.evidenceId,
    );
    if (scene === undefined || unrelated === undefined) throw new Error('Missing fixture inputs');
    const read = vi.fn(() => readFileSync(sourceFile));
    const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), { read });
    expect(() =>
      new SirInspector(snapshot, scene, evidence).inspect({ ...request, evidenceId: unrelated.id }),
    ).toThrow(/citation/);
    expect(read).not.toHaveBeenCalled();
  });

  it('discloses a verified excerpt that is too large for the pinned wire shape', () => {
    const example = input['claim-source']?.response;
    if (example?.section !== 'source' || example.data.status !== 'verified')
      throw new Error('Missing verified source fixture');
    const exact = { ...example, data: { ...example.data, excerpt: '😀'.repeat(4096) } };
    expect(wire.inspection(exact)).toEqual(exact);
    const above = { ...example, data: { ...example.data, excerpt: '😀'.repeat(4097) } };
    expect(wire.inspection(above)).toEqual({
      ...example,
      data: { location: example.data.location, status: 'too-large' },
    });
  });
});
