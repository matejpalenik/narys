import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { ProjectionContextPolicy } from '../../../../packages/projection/src/projection-context';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import pins from '../../../../packages/projection/contract/scoped/generated/policy-pins.json';
import publishedTaskBoardJourney from '../../../storybook/fixtures/taskboard/scoped-journey.json';

const sourceRoot = new URL('../../../storybook/fixtures/taskboard/', import.meta.url);
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(
    new URL('../../../storybook/fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url),
    'utf8',
  ),
);
const draft = SirDraft.reconstruct(snapshot);
const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
if (revision?.kind !== RecordKinds.SourceRevision)
  throw new Error('Missing fixture source revision.');
const primary = {
  repository: revision.repositoryIdentifier,
  revision: revision.revisionIdentifier,
};
const source = {
  read: (_origin: typeof primary, path: string) => readFileSync(new URL(path, sourceRoot)),
};

const scopedWire = new ScopedProjectionWire();

describe('current TaskBoard canonical fixture', () => {
  it('replays published draft.3 TaskBoard requests with the original scene identities', () => {
    for (const saved of publishedTaskBoardJourney.projections) {
      const expected = scopedWire.result(saved);
      if (expected.kind !== 'exact') throw new Error('Missing published TaskBoard scene.');
      const request = scopedWire.request(expected.view.request);
      const projector = SirProjection.forScopedRequest(snapshot, request, 'fixture');

      expect(scopedWire.scene(projector.scene(request))).toEqual(expected.view);
    }
  });

  it('projects a statement effect only through its exact SQL target and witness', async () => {
    const table = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.SqlDatabase.Table && record.descriptiveName === 'tasks',
    );
    const statement = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.SqlDatabase.SqlStatementDefinition &&
        record.descriptiveName?.startsWith('UPDATE tasks SET completed'),
    );
    const definition = snapshot.associations.find(
      ({ kind, sourceId }) =>
        kind === AssociationKinds.SqlDatabase.SpecifiesStatementEffect &&
        sourceId === statement?.id,
    );
    if (!table || !statement || !definition) throw new Error('Missing established TaskBoard SQL.');
    const project = async (input: typeof snapshot) => {
      const request = scopedWire.request({
        schemaVersion: pins.version,
        scope: {
          snapshotId: input.snapshotId,
          anchor: { kind: 'record', recordId: statement.id },
          lens: 'structure',
          perspective: 'data',
          context: { kind: 'contextless' },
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
        rows: 16000,
        items: 30000,
        bytes: 9_000_000,
        timeoutMs: 3000,
      });
      const reader = new InMemoryStructureFacts(input, control);
      const facts = await VerifiedStructureFacts.collect(reader, request, control);
      if (facts.kind !== 'ready') throw new Error(facts.reason);
      const view = scopedWire.scene(
        SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
      );
      if (view.kind !== 'graph') throw new Error('Missing SQL scene.');
      expect(view).toEqual(
        scopedWire.scene(SirProjection.forScopedRequest(input, request, 'fixture').scene(request)),
      );
      return { view, reader, control, facts: facts.value };
    };
    const { view, reader, control, facts } = await project(snapshot);
    const edge = view.edges.find(
      (candidate) => candidate.kind === 'relation' && candidate.family === 'effect',
    );
    if (!edge) throw new Error('Missing witnessed UPDATE effect.');
    expect(edge).toMatchObject({
      contributions: [
        {
          sourceId: statement.id,
          targetId: table.id,
          modality: 'potential-effect',
          witness: {
            kind: 'qualified',
            recordKind: 'sql_database.StatementEffect',
            recordId: definition.targetId,
          },
        },
      ],
    });
    const effect = snapshot.records.find(({ id }) => id === definition.targetId);
    const evidenceId = effect?.evidenceIds[0];
    if (!evidenceId) throw new Error('Missing source for the effect.');
    const selection = {
      schemaVersion: view.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'edge', id: edge.id },
      section: 'source',
      citation: { kind: 'record', recordId: definition.targetId },
      evidenceId,
    } as const;
    const inspected = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      selection,
      control,
    );
    if (inspected.kind !== 'ready') throw new Error(inspected.reason);
    const answered = SirInspector.forStructure(
      inspected.value,
      new PinnedEvidence(EvidenceRevisions.create(primary, []), source),
    ).inspect(selection);
    if (answered.section !== 'source' || answered.data.status !== 'verified')
      throw new Error('Expected verified SQL effect source.');
    expect(answered.data.excerpt).toContain('UPDATE tasks');
    const { snapshotId: previous, ...body } = snapshot;
    const missing = {
      ...body,
      associations: body.associations.filter(({ id }) => id !== definition.id),
      provenance: {
        ...body.provenance,
        associations: body.provenance.associations.filter(
          ({ associationId }) => associationId !== definition.id,
        ),
      },
    };
    const snapshotId = CanonicalIdentity.snapshotId(missing);
    expect(snapshotId).not.toBe(previous);
    const negative = SirDraft.reconstruct(
      new SirSnapshotSchema().payload({ ...missing, snapshotId }),
    );
    negative.verifyEvidence(source, primary, []);
    expect(
      (await project(negative.candidate())).view.edges.some(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'effect',
      ),
    ).toBe(false);
  });

  it('uses the bounded structure reader for the pinned tasks relation', async () => {
    const table = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.SqlDatabase.Table && record.descriptiveName === 'tasks',
    );
    if (!table) throw new Error('Missing TaskBoard tasks table.');
    const request = scopedWire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: table.id },
        lens: 'structure',
        perspective: 'data',
        context: { kind: 'contextless' },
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
      rows: 16000,
      items: 30000,
      bytes: 9_000_000,
      timeoutMs: 3000,
    });
    const facts = await VerifiedStructureFacts.collect(
      new InMemoryStructureFacts(snapshot, control),
      request,
      control,
    );
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const result = scopedWire.scene(
      SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
    );
    expect(result).toEqual(
      scopedWire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
    );
    if (result.kind !== 'graph') throw new Error('Expected the tasks relation graph.');
    expect(
      result.nodes.some(
        ({ recordKind, label }) =>
          recordKind === RecordKinds.SqlDatabase.Table && label === 'tasks',
      ),
    ).toBe(true);
  });

  it('retains the independent association support for the witnessed browser path', () => {
    const associationIds = new Set(
      snapshot.associations.flatMap(({ id, kind }) =>
        kind === AssociationKinds.Frontend.HasBrowserBehaviorPath ? [id] : [],
      ),
    );
    const spanIds = new Set(
      snapshot.provenance.associations.flatMap(({ associationId, supports }) =>
        associationIds.has(associationId) ? supports.flatMap(({ evidenceIds }) => evidenceIds) : [],
      ),
    );
    const span = snapshot.records.find(
      (row) => row.kind === RecordKinds.SourceSpan && spanIds.has(row.id) && row.startLine === 87,
    );
    if (span?.kind !== RecordKinds.SourceSpan)
      throw new Error('Missing the TaskBoard association citation.');
    const retained = RetainedSourceEvidence.capture(snapshot, source);
    const upstream = vi.fn(() => undefined);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(primary, []),
      { read: upstream },
      (_origin, location) =>
        retained
          .entries()
          .find(
            ({ span: pinned }) =>
              pinned.path === location.path &&
              pinned.startByte === location.startByte &&
              pinned.endByteExclusive === location.endByteExclusive,
          ),
    );
    expect(evidence.verify(primary, span)).toBe(
      new PinnedEvidence(EvidenceRevisions.create(primary, []), source).verify(primary, span),
    );
    expect(upstream).not.toHaveBeenCalled();
  });

  it('projects the admitted responsibility memberships through the shared engine', async () => {
    const application = snapshot.records.find(
      (row) =>
        row.kind === RecordKinds.Application &&
        row.descriptiveName === 'TaskBoard Next.js application',
    );
    if (application === undefined) throw new Error('Missing TaskBoard application.');
    const request = scopedWire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: application.id },
        lens: 'structure',
        perspective: 'architecture',
        context: { kind: 'contextless' },
        route: [],
        policyDigest: pins.policyDigest,
        policyVersion: pins.version,
      },
      detail: 'overview',
      mode: 'architecture',
      expandedNodeIds: [],
      budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
    });
    const scene = SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request);
    const control = new StructureReadBudget({
      statements: 120,
      rows: 16000,
      items: 30000,
      bytes: 9_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const projector = SirProjection.forScopedRequest(facts.value, request, 'fixture');
    const bounded = scopedWire.scene(projector.scene(request));
    expect(bounded).toEqual(scene);
    if (scene.kind !== 'graph') throw new Error('Expected TaskBoard architecture.');
    expect(scene.schemaVersion).toBe(pins.version);
    const labels = scene.nodes
      .filter((node) => node.identity === 'primary' && node.membershipSupportIds.length > 0)
      .map(({ label }) => label)
      .toSorted();
    expect(labels).toEqual(['Authentication', 'Backend', 'Database', 'Frontend']);
    const backend = scene.nodes.find(({ label }) => label === 'Backend');
    const authentication = scene.nodes.find(({ label }) => label === 'Authentication');
    const aggregates = scene.edges.filter(
      (edge) =>
        edge.kind === 'relation' &&
        edge.family === 'invocation' &&
        edge.sourceNodeId === backend?.id &&
        edge.targetNodeId === authentication?.id,
    );
    const aggregate = aggregates.find(
      (edge) =>
        edge.kind === 'relation' &&
        edge.contributions.every((c) => c.modality === 'declared-target'),
    );
    const concrete = aggregates.find(
      (edge) =>
        edge.kind === 'relation' &&
        edge.contributions.every((c) => c.modality === 'possible-implementation'),
    );
    if (aggregate?.kind !== 'relation' || concrete?.kind !== 'relation')
      throw new Error('Missing Backend to Authentication invocations.');
    expect(aggregates).toHaveLength(2);
    expect(
      concrete.contributions.map((c) => [c.sourceId, c.targetId, c.contextIds]).sort(),
    ).toEqual(aggregate.contributions.map((c) => [c.sourceId, c.targetId, c.contextIds]).sort());
    expect(aggregate.derivation).toBe('aggregated');
    const records = new Map<string, (typeof snapshot.records)[number]>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const lines = aggregate.contributions.map(({ sourceId, targetId, modality, contextIds }) => {
      expect(modality).toBe('declared-target');
      expect(contextIds).toEqual([]);
      expect(records.get(targetId)?.descriptiveName).toMatch(/resolveSession|mayEdit/);
      return records.get(sourceId)?.evidenceIds.flatMap((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan && span.path.endsWith('/tasks/route.ts')
          ? [span.startLine]
          : [];
      })[0];
    });
    expect(lines.sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([38, 40, 46, 48, 62, 69]);
    const contributions = projector.contributions(aggregate.id);
    if (!contributions) throw new Error('Missing inspectable aggregate contributions.');
    const binding = {
      schemaVersion: bounded.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: bounded.sceneId,
      selection: { kind: 'edge', id: aggregate.id },
    } as const;
    expect(
      SirInspector.contributionPage(
        bounded,
        {
          ...binding,
          section: 'contributions',
          page: { offset: 2, limit: 2 },
        },
        contributions,
      ).page,
    ).toMatchObject({
      totalKnown: 6,
      nextOffset: 4,
      entries: contributions.slice(2, 4),
    });
    const [call] = aggregate.contributions;
    const evidenceId = call === undefined ? undefined : records.get(call.sourceId)?.evidenceIds[0];
    if (!call || !evidenceId) throw new Error('Missing original call evidence.');
    const sourceRequest = {
      ...binding,
      section: 'source',
      citation: { kind: 'record', recordId: call.sourceId },
      evidenceId,
    } as const;
    const selection = await VerifiedStructureSelection.collect(
      reader,
      facts.value,
      bounded,
      sourceRequest,
      control,
    );
    if (selection.kind !== 'ready') throw new Error(selection.reason);
    const pinned = SirInspector.forStructure(
      selection.value,
      new PinnedEvidence(EvidenceRevisions.create(primary, []), source),
    ).inspect(sourceRequest);
    if (pinned.section !== 'source' || pinned.data.status !== 'verified')
      throw new Error('Expected verified call evidence.');
    expect(pinned.data.excerpt).toMatch(/resolveSession|mayEdit/);
    const patch = snapshot.records.find(
      (row) =>
        row.kind === RecordKinds.Operation &&
        row.extensions?.[ExtensionFields.Backend.HttpMethod]?.[0] === 'PATCH',
    );
    const receiver = scene.edges.find(
      (edge) =>
        edge.kind === 'relation' &&
        edge.family === 'request' &&
        edge.contributions.some(({ targetId }) => targetId === patch?.id),
    );
    if (patch === undefined || receiver?.kind !== 'relation')
      throw new Error('Expected the pinned PATCH receiver.');
    expect(receiver.derivation).toBe('derived');
    expect(
      receiver.contributions.some(
        ({ targetId, modality }) => targetId === patch.id && modality === 'configured',
      ),
    ).toBe(true);
    expect(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)).toEqual(
      scene,
    );
  });

  it('reads the witnessed PATCH body and its exact incident flow without the rest of the snapshot', async () => {
    const backend = snapshot.records.find(
      ({ kind, descriptiveName }) =>
        kind === RecordKinds.Component && descriptiveName === 'Backend',
    );
    const operation = snapshot.records.find(
      ({ kind, descriptiveName }) =>
        kind === RecordKinds.Operation && descriptiveName === 'Apply task operations',
    );
    const exposure = snapshot.associations.find(
      ({ kind, sourceId, targetId }) =>
        kind === AssociationKinds.ExposesOperation &&
        sourceId === backend?.id &&
        targetId === operation?.id,
    );
    const implementation = snapshot.associations.find(
      ({ kind, sourceId }) => kind === AssociationKinds.ImplementedBy && sourceId === operation?.id,
    );
    if (exposure === undefined || implementation === undefined)
      throw new Error('Missing witnessed PATCH implementation.');
    const request = scopedWire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: implementation.targetId },
        lens: 'body',
        perspective: 'behaviour',
        context: { kind: 'contextless' },
        route: [
          {
            kind: 'capabilities',
            fromId: exposure.sourceId,
            toId: exposure.targetId,
            supportIds: [exposure.id],
          },
          {
            kind: 'implementations',
            fromId: implementation.sourceId,
            toId: implementation.targetId,
            supportIds: [implementation.id],
          },
        ],
        policyDigest: pins.policyDigest,
        policyVersion: pins.version,
      },
      detail: 'implementation',
      mode: 'control-flow',
      expandedNodeIds: [],
      budget: { maxPrimary: 128, maxNodes: 256, maxEdges: 512 },
    });
    const budget = new StructureReadBudget(
      {
        statements: 120,
        rows: 4_000,
        bytes: 4 * 1024 * 1024,
        items: 5_000,
        timeoutMs: 5_000,
      },
      new AbortController().signal,
    );
    const reader = new InMemoryStructureFacts(snapshot, budget);
    const result = await VerifiedStructureFacts.collect(reader, request, budget);
    if (result.kind !== 'ready')
      throw new Error(`The bounded PATCH cut failed with ${result.reason}.`);
    expect(result.value.facts.records.length).toBeLessThan(160);
    const bounded = scopedWire.scene(
      SirProjection.forScopedRequest(result.value, request, 'fixture').scene(request),
    );
    const whole = SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request);
    expect(bounded).toEqual(whole);
    if (bounded.kind !== 'graph') throw new Error('Expected the exact PATCH graph.');
    const transitions = bounded.edges.filter((edge) => edge.kind === 'control-flow');
    expect(transitions).toHaveLength(59);
    expect(new Set(transitions.map(({ transitionId }) => transitionId)).size).toBe(59);
    expect(bounded.flowInventory?.omitted).toMatchObject({ kind: 'inline', ids: [] });
    expect(bounded.flowInventory?.hiddenInternal).toMatchObject({ kind: 'inline', ids: [] });
  });

  it('verifies its exact source and cannot enter production admission', async () => {
    expect(draft.verifyEvidence(source, primary, [])).toBe(642);
    const ontology = vi.fn(() => Promise.resolve());
    const authority = vi.fn(() => Promise.resolve());
    await expect(
      SirSnapshot.admit(
        draft,
        { primary, dependencies: [], source },
        { verify: ontology },
        { verify: authority },
      ),
    ).rejects.toThrow(/Fixture provenance is forbidden/);
    expect(ontology).not.toHaveBeenCalled();
    expect(authority).not.toHaveBeenCalled();
  });

  it('uses the checked application context only where the actual target binding applies', () => {
    const contexts = snapshot.contexts.filter(({ kind }) => kind === 'application-resolution');
    const ingress = contexts.map((context) => ({
      context,
      lines: context.evidenceIds
        .map((id) => snapshot.records.find((row) => row.id === id))
        .map((span) => (span?.kind === 'SourceSpan' ? span.startLine : 0))
        .sort((a, b) => a - b),
    }));
    expect(ingress.map((group) => group.lines)).toEqual(expect.arrayContaining([[41, 58], [71]]));
    expect(contexts).toHaveLength(2);
    const context = ingress.find((group) => group.lines.includes(71))?.context;
    const save = snapshot.records.find(
      (row) => row.kind === RecordKinds.CallSite && row.descriptiveName === 'Save changed tasks',
    );
    if (context === undefined || save?.kind !== RecordKinds.CallSite)
      throw new Error('Missing the checked route and save call.');
    const global = ProjectionContextPolicy.resolve({ kind: 'contextless' }, snapshot.contexts);
    const selected = ProjectionContextPolicy.resolve(
      { kind: 'selected', ids: [context.id] },
      snapshot.contexts,
    );
    const implementation = snapshot.records.filter(
      (row) =>
        row.kind === RecordKinds.TargetBinding &&
        row.bindingLevel === 'implementation' &&
        row.contextId !== undefined,
    );
    expect(implementation).toHaveLength(4);
    expect(implementation.every((binding) => !global.allows(binding))).toBe(true);
    expect(implementation.filter((binding) => selected.allows(binding))).toHaveLength(2);
    expect(
      save.applicableBindingIds.map((id) => snapshot.records.find((row) => row.id === id)),
    ).toEqual([
      expect.objectContaining({ bindingLevel: 'declared' }),
      expect.objectContaining({ bindingLevel: 'implementation', contextId: context.id }),
    ]);
  });
});
