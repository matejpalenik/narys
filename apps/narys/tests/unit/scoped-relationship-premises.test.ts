import type { ScopedExactScene, ScopedProjectionRequest } from '@narys/projection/scoped-model';
import { expect, it } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector } from '@narys/projection/inspector';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import {
  StructureReadBudget,
  VerifiedMemberPrefix,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { HttpBrowserSourceFixture } from '../support/http-browser-source-fixture';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
const origin = { repository: 'sample/independent', revision: '6'.repeat(40) };

class RelationshipPremiseFixture {
  private constructor() {}

  public static compiler(this: void, files: Record<string, string>): Snapshot {
    return new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt: '2026-12-05T00:00:00Z',
        files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
      })
      .candidate();
  }

  public static scope(this: void, snapshot: Snapshot, anchor: string): ScopedProjectionRequest {
    return wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: anchor },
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
  }

  public static async graph(
    this: void,
    snapshot: Snapshot,
    anchor: string,
  ): Promise<Extract<ScopedExactScene, { kind: 'graph' }>> {
    const request = RelationshipPremiseFixture.scope(snapshot, anchor);
    const control = new StructureReadBudget({
      statements: 100,
      rows: 10000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 10000,
    });
    const reader = new InMemoryStructureFacts(snapshot, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const exact = wire.scene(
      SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
    );
    const full = wire.scene(
      SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
    );
    expect(exact).toEqual(full);
    if (exact.kind !== 'graph') throw new Error('expected graph');
    return exact;
  }

  public static replace(this: void, { snapshotId: previousId, ...body }: Snapshot): Snapshot {
    const snapshotId = CanonicalIdentity.snapshotId(body);
    expect(snapshotId).not.toBe(previousId);
    return SirDraft.reconstruct({
      ...body,
      snapshotId,
    }).candidate();
  }

  public static evidence(this: void, files: Readonly<Record<string, string>>): PinnedEvidence {
    const pinned = new Map(Object.entries(files));
    return new PinnedEvidence(EvidenceRevisions.create(origin, []), {
      read: (_origin, path) => {
        const source = pinned.get(path);
        return source === undefined ? undefined : Buffer.from(source);
      },
    });
  }
}

const wire = new ScopedProjectionWire();

it('preserves bounded progress when the first canonical membership window is context-withheld', async () => {
  const path = 'prefix.ts';
  const text = 'export function first() {} export function second() {} export function third() {}';
  const checked = RelationshipPremiseFixture.compiler({ [path]: text });
  const sourceModule = checked.records.find(
    (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === path,
  );
  const [first, second] = checked.associations
    .filter(
      ({ sourceId, kind }) => sourceId === sourceModule?.id && kind === AssociationKinds.Declares,
    )
    .sort((a, b) => (a.targetId < b.targetId ? -1 : Number(a.targetId > b.targetId)));
  const premise = checked.provenance.associations.find(
    ({ associationId }) => associationId === first?.id,
  );
  if (!sourceModule || !first || !second || !premise?.supports[0])
    throw new Error('Missing fixture membership.');
  const context = {
    id: 'alternate-app',
    kind: 'application-resolution' as const,
    evidenceIds: premise.supports[0].evidenceIds,
  };
  const snapshot = RelationshipPremiseFixture.replace({
    ...checked,
    contexts: [...checked.contexts, context],
    provenance: {
      ...checked.provenance,
      associations: checked.provenance.associations.map((assertion) =>
        assertion === premise
          ? {
              ...assertion,
              supports: assertion.supports.map((support) => ({
                ...support,
                contextId: context.id,
              })),
            }
          : assertion,
      ),
    },
  });
  SirDraft.reconstruct(new SirSnapshotSchema().payload(snapshot)).verifyEvidence(
    { read: () => Buffer.from(text) },
    origin,
    [],
  );
  const request = wire.request({
    ...RelationshipPremiseFixture.scope(snapshot, sourceModule.id),
    mode: 'membership',
    budget: { maxPrimary: 1, maxNodes: 1, maxEdges: 1 },
  });
  const control = new StructureReadBudget({
    statements: 100,
    rows: 10000,
    items: 10000,
    bytes: 5_000_000,
    timeoutMs: 10000,
  });
  const reader = new InMemoryStructureFacts(snapshot, control);
  const prefix = await VerifiedMemberPrefix.collect(reader, request, control);
  expect(prefix).toMatchObject({ kind: 'ready', value: { entries: [], next: first.targetId } });
  if (prefix.kind !== 'ready') throw new Error(prefix.reason);
  const resumed = await VerifiedMemberPrefix.collect(reader, request, control, prefix.value.next);
  expect(resumed).toMatchObject({
    kind: 'ready',
    value: { entries: [{ recordId: second.targetId }] },
  });
});

it('discloses a scoped canonical unresolved module reference', async () => {
  const x = RelationshipPremiseFixture.compiler({
    'entry.ts': "import { unavailable } from './lib'; export const value = unavailable;",
    'lib.ts': 'export const present = 1;',
  });
  const entry = x.records.find(
    (r) => r.kind === RecordKinds.SourceModule && r.descriptiveName === 'entry.ts',
  );
  const resolution = x.records.find(
    (r) => r.kind === RecordKinds.ModuleReferenceResolution && r.outcome === 'unresolved',
  );
  if (!entry || !resolution) throw new Error('expected unresolved admitted reference');
  const projected = await RelationshipPremiseFixture.graph(x, entry.id);
  expect(
    projected.edges.some((e) => e.kind === 'relation' && e.family === 'module-reference'),
  ).toBe(false);
  expect(projected.disclosures).toContainEqual(
    expect.objectContaining({ reason: 'unresolved-target' }),
  );
});

it('groups two calls at their lexical owners and preserves the exact bindings on expansion', async () => {
  const path = 'scope.ts';
  const text = [
    'export class A { execute() { B.target(1); return B.target(2); } }',
    'export class B { static target(x: number) { return x; } }',
  ].join('\n');
  const canonical = SirDraft.reconstruct(
    new SirSnapshotSchema().payload(RelationshipPremiseFixture.compiler({ [path]: text })),
  );
  canonical.verifyEvidence(
    { read: (_origin, name) => (name === path ? Buffer.from(text) : undefined) },
    origin,
    [],
  );
  const snapshot = canonical.candidate();
  const sourceModule = snapshot.records.find(
    (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === path,
  );
  if (!sourceModule) throw new Error('Missing fixture module.');
  const overview = await RelationshipPremiseFixture.graph(snapshot, sourceModule.id);
  const a = overview.nodes.find(({ label }) => label === 'A');
  const b = overview.nodes.find(({ label }) => label === 'B');
  if (!a || !b) throw new Error('Missing lexical owner placements.');
  const group = overview.edges.find(
    (candidate) =>
      candidate.kind === 'relation' &&
      candidate.family === 'invocation' &&
      candidate.sourceNodeId === a.id &&
      candidate.targetNodeId === b.id,
  );
  if (group?.kind !== 'relation') throw new Error('Missing rolled-up method calls.');
  expect(group.derivation).toBe('aggregated');
  expect(group.contributions).toHaveLength(2);
  const occurrences = snapshot.records.filter(
    (row) =>
      row.kind === RecordKinds.CallSite &&
      group.contributions.some(({ sourceId }) => sourceId === row.id),
  );
  expect(occurrences).toHaveLength(2);
  const request = { ...overview.request, expandedNodeIds: [a.id] };
  const control = new StructureReadBudget({
    statements: 100,
    rows: 10000,
    items: 10000,
    bytes: 5_000_000,
    timeoutMs: 10000,
  });
  const bounded = await VerifiedStructureFacts.collect(
    new InMemoryStructureFacts(snapshot, control),
    request,
    control,
  );
  if (bounded.kind !== 'ready') throw new Error(bounded.reason);
  const expanded = wire.scene(
    SirProjection.forScopedRequest(bounded.value, request, 'fixture').scene(request),
  );
  if (expanded.kind !== 'graph') throw new Error('Missing expanded architecture.');
  const method = expanded.nodes.find(({ label }) => label === 'execute');
  const shown = expanded.edges.find(
    (edge) =>
      edge.kind === 'relation' &&
      edge.family === 'invocation' &&
      edge.sourceNodeId === method?.id &&
      edge.targetNodeId === b.id,
  );
  if (shown?.kind !== 'relation') throw new Error('Missing invocation from the expanded method.');
  expect(
    shown.contributions.map(({ sourceId, targetId, witness }) => ({ sourceId, targetId, witness })),
  ).toEqual(
    group.contributions.map(({ sourceId, targetId, witness }) => ({ sourceId, targetId, witness })),
  );
  const bindings = new Set(
    group.contributions.flatMap(({ witness }) =>
      witness.kind === 'binding' ? witness.bindingIds : [],
    ),
  );
  const binding = snapshot.records.find(({ id }) => bindings.has(id));
  if (!binding) throw new Error('Missing canonical invocation binding.');
  const context = {
    id: 'alternate-app',
    kind: 'application-resolution' as const,
    evidenceIds: binding.evidenceIds,
  };
  const qualified = RelationshipPremiseFixture.replace({
    ...snapshot,
    contexts: [...snapshot.contexts, context],
    provenance: {
      ...snapshot.provenance,
      facts: snapshot.provenance.facts.map((fact) =>
        bindings.has(fact.subjectId)
          ? {
              ...fact,
              supports: fact.supports.map((support) => ({ ...support, contextId: context.id })),
            }
          : fact,
      ),
    },
  });
  SirDraft.reconstruct(new SirSnapshotSchema().payload(qualified)).verifyEvidence(
    { read: () => Buffer.from(text) },
    origin,
    [],
  );
  const withheld = await RelationshipPremiseFixture.graph(qualified, sourceModule.id);
  expect(
    withheld.edges.some((edge) => edge.kind === 'relation' && edge.family === 'invocation'),
  ).toBe(false);
  expect(withheld.disclosures.map(({ reason }) => reason)).toContain('context-excluded');
  expect(withheld.disclosures.map(({ reason }) => reason)).not.toContain('unresolved-target');
});

it('keeps bounded reads and materialization constant as the unrelated fixture grows', async () => {
  const path = 'local.ts';
  const local =
    'export function read() { return 73; } export function use() { read(); return read(); }';
  const results = [];
  for (const extra of [0, 25, 100]) {
    const files: Record<string, string> = { [path]: local };
    for (let index = 0; index < extra; index++) {
      files[`unrelated/${index}.ts`] =
        `export interface Item${index} { id: string } export function item${index}() { return ${index}; }`;
    }
    const validated = SirDraft.reconstruct(
      new SirSnapshotSchema().payload(RelationshipPremiseFixture.compiler(files)),
    );
    validated.verifyEvidence(
      {
        read: (_origin, name) => (files[name] === undefined ? undefined : Buffer.from(files[name])),
      },
      origin,
      [],
    );
    const input = validated.candidate();
    const root = input.records.find(
      (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === path,
    );
    if (!root) throw new Error('Missing local source module.');
    const request = RelationshipPremiseFixture.scope(input, root.id);
    const control = new StructureReadBudget({
      statements: 100,
      rows: 10000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 10000,
    });
    const reader = new InMemoryStructureFacts(input, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const output = wire.scene(
      SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
    );
    if (output.kind !== 'graph') throw new Error('Expected the exact local graph.');
    expect(
      output.edges.filter((edge) => edge.kind === 'relation' && edge.family === 'invocation'),
    ).toMatchObject([{ derivation: 'aggregated', contributions: [{}, {}] }]);
    const { statements, rows, items, bytes } = control.metrics();
    results.push({
      statements,
      rows,
      items,
      bytes,
      records: facts.value.facts.records.length,
      associations: facts.value.facts.associations.length,
      outputBytes: Buffer.byteLength(JSON.stringify(output)),
    });
  }
  expect(results[1]).toEqual(results[0]);
  expect(results[2]).toEqual(results[0]);
});

it('discloses a relevant HTTP receiver withheld by context', async () => {
  const x = RelationshipPremiseFixture.compiler(HttpBrowserSourceFixture.sources);
  const sending = x.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'send',
  );
  const assessment = x.records.find(
    (r) => r.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
  );
  if (!sending || !assessment) throw new Error('expected sender and receiver witness');
  const context = {
    id: 'other-app',
    kind: 'application-resolution',
    evidenceIds: assessment.evidenceIds,
  } as const;
  const snapshot = RelationshipPremiseFixture.replace({
    ...x,
    contexts: [...x.contexts, context],
    provenance: {
      ...x.provenance,
      facts: x.provenance.facts.map((f) =>
        f.subjectId === assessment.id
          ? { ...f, supports: f.supports.map((s) => ({ ...s, contextId: context.id })) }
          : f,
      ),
    },
  });
  const positive = await RelationshipPremiseFixture.graph(x, sending.id);
  expect(positive.edges.some((e) => e.kind === 'relation' && e.family === 'request')).toBe(true);
  const withheld = await RelationshipPremiseFixture.graph(snapshot, sending.id);
  expect(withheld.edges.some((e) => e.kind === 'relation' && e.family === 'request')).toBe(false);
  expect(withheld.disclosures).toContainEqual(
    expect.objectContaining({ reason: 'context-excluded' }),
  );
});

it('does not repoint an HTTP receiver to an unrelated owner which exposes the same operation', async () => {
  const x = RelationshipPremiseFixture.compiler(HttpBrowserSourceFixture.sources);
  const panel = x.records.find(
    (r) =>
      r.kind === RecordKinds.SourceModule && r.descriptiveName === HttpBrowserSourceFixture.panel,
  );
  const sender = x.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'send',
  );
  const receiver = x.records.find(
    (r) => r.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
  );
  const operation = x.records.find(
    (r) =>
      r.kind === RecordKinds.Operation &&
      r.id ===
        receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.ReceivingOperation]?.[0],
  );
  const producer = x.provenance.runs[0];
  if (
    panel?.kind !== RecordKinds.SourceModule ||
    !sender ||
    !receiver ||
    operation?.kind !== RecordKinds.Operation ||
    !producer
  )
    throw new Error('expected starting facts');
  const identity = { policy: 'logical-boundary' as const, key: 'visible-shared-operation-owner' };
  const ownerId = CanonicalIdentity.recordId<typeof RecordKinds.Component>(origin, identity);
  const producerEvidence = { basis: 'source-supported' as const, evidenceIds: panel.evidenceIds };
  const writer = new SemanticContributions(x, origin, {
    ...producer,
    id: 'independent-proof',
    producer: 'independent-proof',
  });
  writer.record(
    {
      id: ownerId,
      kind: RecordKinds.Component,
      identity,
      descriptiveName: 'Shared interface owner',
      evidenceIds: panel.evidenceIds,
    },
    producerEvidence,
  );
  writer.associate(
    {
      id: CanonicalIdentity.associationId('StructuralPart', panel.id, ownerId),
      kind: AssociationKinds.StructuralPart,
      sourceId: panel.id,
      targetId: ownerId,
    },
    producerEvidence,
  );
  writer.associate(
    {
      id: CanonicalIdentity.associationId('ExposesOperation', ownerId, operation.id),
      kind: AssociationKinds.ExposesOperation,
      sourceId: ownerId,
      targetId: operation.id,
    },
    producerEvidence,
  );
  const snapshot = writer.finish(x.ontology).candidate();
  const view = await RelationshipPremiseFixture.graph(snapshot, panel.id);
  const edge = view.edges.find((e) => e.kind === 'relation' && e.family === 'request');
  if (edge?.kind !== 'relation') throw new Error('Expected the routed request.');
  const target = view.nodes.find((n) => n.id === edge.targetNodeId);
  expect(target).toMatchObject({ identity: 'alias', canonicalId: operation.id });
});

it('does not count two witnesses for one compatible HTTP occurrence as two interactions', async () => {
  const x = RelationshipPremiseFixture.compiler(HttpBrowserSourceFixture.sources);
  const assessment = x.records.find(
    (r) => r.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
  );
  const sender = x.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'send',
  );
  const producer = x.provenance.runs[0];
  if (!assessment || !sender || !producer) throw new Error('expected starting facts');
  const identity = {
    policy: 'contextual-finding' as const,
    key: 'second-verified-receiver-assessment',
  };
  const id = CanonicalIdentity.recordId<
    typeof RecordKinds.FrontendBackendBridge.ReceiverAssessment
  >(origin, identity);
  const writer = new SemanticContributions(x, origin, {
    ...producer,
    id: 'independent-proof',
    producer: 'independent-proof',
  });
  writer.record(
    { ...assessment, id, identity },
    { basis: 'source-supported', evidenceIds: assessment.evidenceIds },
  );
  const snapshot = writer.finish(x.ontology).candidate();
  const view = await RelationshipPremiseFixture.graph(snapshot, sender.id);
  const edges = view.edges.filter((e) => e.kind === 'relation' && e.family === 'request');
  expect(edges).toHaveLength(1);
  const [edge] = edges;
  if (edge?.kind !== 'relation') throw new Error('Expected the routed request.');
  expect(edge.contributions).toHaveLength(1);
  const inspected = new SirInspector(
    snapshot,
    view,
    RelationshipPremiseFixture.evidence(HttpBrowserSourceFixture.sources),
  ).inspect({
    schemaVersion: view.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: view.sceneId,
    selection: { kind: 'edge', id: edge.id },
    section: 'subjects',
    page: { offset: 0, limit: 64 },
  });
  if (inspected.section !== 'subjects') throw new Error('Expected checked request premises.');
  const recordIds = inspected.page.entries.flatMap((entry) =>
    entry.kind === 'record' ? [entry.record.id] : [],
  );
  expect(recordIds).toContain(assessment.id);
  expect(recordIds).toContain(id);
});

it('discloses a scoped unresolved invocation occurrence', async () => {
  const x = RelationshipPremiseFixture.compiler({
    'entry.ts': 'export function origin() { missing(); }',
  });
  const owner = x.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'origin',
  );
  const call = x.records.find(
    (r) => r.kind === RecordKinds.CallSite && r.applicableBindingIds.length === 0,
  );
  if (!owner || !call) throw new Error('expected unresolved invocation');
  const projected = await RelationshipPremiseFixture.graph(x, owner.id);
  expect(projected.edges.some((e) => e.kind === 'relation' && e.family === 'invocation')).toBe(
    false,
  );
  expect(projected.disclosures).toContainEqual(
    expect.objectContaining({ reason: 'unresolved-target' }),
  );
});

it('withholds names supplied only by competing wildcard re-exports', async () => {
  const snapshot = RelationshipPremiseFixture.compiler({
    'entry.ts': "import { x } from './barrel'; export const value = x;",
    'barrel.ts': "export * from './a'; export * from './b';",
    'a.ts': 'export const x = 1;',
    'b.ts': 'export const x = 2;',
  });
  const entry = snapshot.records.find(
    (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === 'entry.ts',
  );
  if (entry === undefined) throw new Error('Missing source entry.');
  const view = await RelationshipPremiseFixture.graph(snapshot, entry.id);
  expect(
    view.edges.some((edge) => edge.kind === 'relation' && edge.family === 'module-reference'),
  ).toBe(false);
  expect(view.disclosures).toContainEqual(expect.objectContaining({ reason: 'unresolved-target' }));
});

it('refuses to inspect a re-export whose ordered witness was reversed', async () => {
  const files = {
    'entry.ts': "import { mapped } from './barrel'; export const value = mapped;",
    'barrel.ts': "export { source as mapped } from './a';",
    'a.ts': 'export const source = 1;',
  };
  const snapshot = RelationshipPremiseFixture.compiler(files);
  const entry = snapshot.records.find(
    (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === 'entry.ts',
  );
  if (entry === undefined) throw new Error('Missing source entry.');
  const exact = await RelationshipPremiseFixture.graph(snapshot, entry.id);
  const selected = exact.edges.find(
    (edge) => edge.kind === 'relation' && edge.family === 'module-reference',
  );
  if (selected === undefined) throw new Error('Missing the witnessed module reference.');
  const reversed = wire.scene({
    ...exact,
    edges: exact.edges.map((edge) =>
      edge.id !== selected.id || edge.kind !== 'relation'
        ? edge
        : {
            ...edge,
            contributions: edge.contributions.map((contribution) =>
              contribution.witness.kind !== 'qualified'
                ? contribution
                : {
                    ...contribution,
                    witness: {
                      ...contribution.witness,
                      orderedWitness: contribution.witness.orderedWitness.toReversed(),
                    },
                  },
            ),
          },
    ),
  });
  const request = {
    schemaVersion: exact.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: exact.sceneId,
    selection: { kind: 'edge', id: selected.id },
    section: 'overview',
  } as const;
  expect(
    new SirInspector(snapshot, exact, RelationshipPremiseFixture.evidence(files)).inspect(request)
      .section,
  ).toBe('overview');
  expect(() =>
    new SirInspector(snapshot, reversed, RelationshipPremiseFixture.evidence(files)).inspect(
      request,
    ),
  ).toThrow('Module premises');
});

it('discloses that context excludes a checked invocation target', async () => {
  const compiled = RelationshipPremiseFixture.compiler({
    'entry.ts': 'function target() { return 1; } export function origin() { return target(); }',
  });
  const owner = compiled.records.find(
    (row) => row.kind === RecordKinds.Callable && row.callableName === 'origin',
  );
  const target = compiled.records.find(
    (row) => row.kind === RecordKinds.Callable && row.callableName === 'target',
  );
  if (owner?.kind !== RecordKinds.Callable || target?.kind !== RecordKinds.Callable)
    throw new Error('Missing established call endpoints.');
  const context = {
    id: 'alternate-application',
    kind: 'application-resolution',
    evidenceIds: target.evidenceIds,
  } as const;
  const snapshot = RelationshipPremiseFixture.replace({
    ...compiled,
    contexts: [...compiled.contexts, context],
    provenance: {
      ...compiled.provenance,
      facts: compiled.provenance.facts.map((fact) =>
        fact.subjectId === target.id
          ? {
              ...fact,
              supports: fact.supports.map((support) => ({ ...support, contextId: context.id })),
            }
          : fact,
      ),
    },
  });
  const original = await RelationshipPremiseFixture.graph(compiled, owner.id);
  expect(
    original.edges.some((edge) => edge.kind === 'relation' && edge.family === 'invocation'),
  ).toBe(true);
  const view = await RelationshipPremiseFixture.graph(snapshot, owner.id);
  expect(view.edges.some((edge) => edge.kind === 'relation' && edge.family === 'invocation')).toBe(
    false,
  );
  expect(view.disclosures).toMatchObject([
    { reason: 'context-excluded', related: { kind: 'inline', ids: [owner.id] } },
  ]);
});

it('returns a budget fallback when a proved re-export witness exceeds the graph contract', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 44 }, (_, index) => [
      `barrel${index}.ts`,
      index === 43 ? 'export const x = 1;' : `export { x } from './barrel${index + 1}';`,
    ]),
  );
  const snapshot = RelationshipPremiseFixture.compiler({
    'entry.ts': "import { x } from './barrel0'; export const value = x;",
    ...files,
  });
  const entry = snapshot.records.find(
    (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === 'entry.ts',
  );
  if (entry === undefined) throw new Error('Missing original module.');
  const original = snapshot.records.find(
    (row) => row.kind === RecordKinds.WrittenModuleReference && row.moduleId === entry.id,
  );
  if (original === undefined) throw new Error('Missing written module reference.');
  expect(
    snapshot.records.find(
      (row) =>
        row.kind === RecordKinds.ModuleReferenceResolution && row.referenceId === original.id,
    ),
  ).toMatchObject({ outcome: 'resolved' });
  const request = RelationshipPremiseFixture.scope(snapshot, entry.id);
  const work = new StructureReadBudget({
    statements: 240,
    rows: 10000,
    items: 10000,
    bytes: 5_000_000,
    timeoutMs: 10000,
  });
  const facts = await VerifiedStructureFacts.collect(
    new InMemoryStructureFacts(snapshot, work),
    request,
    work,
  );
  if (facts.kind !== 'ready') throw new Error(facts.reason);
  const bounded = wire.scene(
    SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
  );
  expect(bounded).toEqual(
    wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
  );
  expect(bounded).toMatchObject({
    kind: 'member-list',
    reason: 'budget',
    disclosures: [{ reason: 'budget-omission', subjectId: entry.id }],
  });
});

it('returns a budget fallback when a single invocation has too many admitted binding witnesses', async () => {
  const compiled = RelationshipPremiseFixture.compiler({
    'entry.ts': 'function target() { return 1; } export function origin() { return target(); }',
  });
  const owner = compiled.records.find(
    (row) => row.kind === RecordKinds.Callable && row.callableName === 'origin',
  );
  const call = compiled.records.find(
    (row) => row.kind === RecordKinds.CallSite && row.callerId === owner?.id,
  );
  if (owner === undefined || call?.kind !== RecordKinds.CallSite)
    throw new Error('Missing established invocation.');
  const binding = compiled.records.find(
    (row) => row.kind === RecordKinds.TargetBinding && call.applicableBindingIds.includes(row.id),
  );
  const [run] = compiled.provenance.runs;
  if (binding?.kind !== RecordKinds.TargetBinding || run === undefined)
    throw new Error('Missing established binding.');
  const witnesses = Array.from({ length: 128 }, (_, index) => {
    const identity = {
      policy: 'contextual-finding' as const,
      key: CanonicalIdentity.tuple(['admitted-target-witness', index]),
    };
    return {
      ...binding,
      identity,
      id: CanonicalIdentity.recordId<typeof RecordKinds.TargetBinding>(origin, identity),
    };
  });
  const records = compiled.records.map((record) =>
    record.id !== call.id
      ? record
      : {
          ...call,
          applicableBindingIds: [...call.applicableBindingIds, ...witnesses.map(({ id }) => id)],
        },
  );
  const body = { ...compiled, records: [...records, ...witnesses] };
  const existing = new Set([
    ...compiled.provenance.facts.map(({ subjectId, predicateIri, object }) =>
      SirRdfStatements.key({ subject: subjectId, predicate: predicateIri, object }),
    ),
    ...compiled.associations.map((association) =>
      SirRdfStatements.key(SirRdfStatements.association(association)),
    ),
  ]);
  const added = SirRdfStatements.assertedBy(body).flatMap((statement) => {
    if (existing.has(SirRdfStatements.key(statement))) return [];
    const record = body.records.find(({ id }) => id === statement.subject);
    if (record === undefined) throw new Error('Missing assertion subject.');
    return [
      {
        subjectId: record.id,
        predicateIri: statement.predicate,
        object: statement.object,
        supports: [
          { runId: run.id, basis: 'deterministic' as const, evidenceIds: record.evidenceIds },
        ],
      },
    ];
  });
  const snapshot = RelationshipPremiseFixture.replace(
    new SirSnapshotSchema().payload({
      ...body,
      provenance: { ...compiled.provenance, facts: [...compiled.provenance.facts, ...added] },
    }),
  );
  const request = RelationshipPremiseFixture.scope(snapshot, owner.id);
  const control = new StructureReadBudget({
    statements: 100,
    rows: 10000,
    items: 10000,
    bytes: 5_000_000,
    timeoutMs: 10000,
  });
  const facts = await VerifiedStructureFacts.collect(
    new InMemoryStructureFacts(snapshot, control),
    request,
    control,
  );
  if (facts.kind !== 'ready') throw new Error(facts.reason);
  const bounded = wire.scene(
    SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
  );
  expect(bounded).toEqual(
    wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
  );
  expect(bounded).toMatchObject({
    kind: 'member-list',
    reason: 'budget',
    disclosures: [{ reason: 'budget-omission', subjectId: owner.id }],
  });
});
