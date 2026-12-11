import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Snapshot } from '@narys/semantic-model';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import type {
  ProjectionInspectionRequest,
  ScopedExactScene,
  ScopedProjectionRequest,
} from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import { ContextualWorkflowFixture } from '../../narys/tests/support/contextual-workflow-fixture';
import { WorkHandoffFixture } from '../../narys/tests/support/work-handoff-fixture';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const bytes = Buffer.from(ContextualWorkflowFixture.source());
const origin = { repository: 'fixture:workflow', revision: CanonicalIdentity.sha256(bytes) };
const { path } = WorkHandoffFixture;
const startedAt = '2026-12-05T00:00:00.000Z';
const structure = new TypeScriptSirAnalysis()
  .extract({ origin, files: [{ path, bytes }], startedAt })
  .candidate();
const { draft } = WorkHandoffFixture.bind({
  origin,
  structure,
  bytes,
  startedAt,
  background: false,
  findings: ContextualWorkflowFixture.findings('Disk.save', 2),
});
const source = {
  read: (_origin: typeof origin, filename: string) => (filename === path ? bytes : undefined),
};
draft.verifyEvidence(source, origin, []);
const snapshot = new SirSnapshotSchema().payload(draft.candidate());
const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
const system = snapshot.records.find(({ kind }) => kind === 'System');
assert(system);
const wire = new ScopedProjectionWire();
const provider = new WorkspaceProjectionProvider('fixture-workflow');
const initial = wire.request({
  schemaVersion: pins.version,
  scope: {
    snapshotId: snapshot.snapshotId,
    anchor: { kind: 'record', recordId: system.id },
    lens: 'structure',
    perspective: 'architecture',
    context: { kind: 'contextless' },
    route: [],
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
  detail: 'overview',
  mode: 'architecture',
  budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
  expandedNodeIds: [],
});

type WorkflowInspectionFields = Pick<ProjectionInspectionRequest, 'selection'> &
  (
    | { readonly section: 'overview' }
    | Pick<
        Extract<ProjectionInspectionRequest, { section: 'evidence' }>,
        'section' | 'citation' | 'page'
      >
    | Pick<
        Extract<ProjectionInspectionRequest, { section: 'source' }>,
        'section' | 'citation' | 'evidenceId'
      >
  );

type WorkflowInspection = {
  readonly request: ReturnType<ScopedProjectionWire['inspectorRequest']>;
  readonly response: ReturnType<ScopedProjectionWire['inspection']>;
};

type WorkflowCapture = {
  readonly view: ScopedExactScene;
  readonly result: ReturnType<ScopedProjectionWire['result']>;
  readonly inspect: (fields: WorkflowInspectionFields) => Promise<WorkflowInspection>;
};

class WorkflowProjectionJourney {
  readonly #snapshot: Snapshot;
  readonly #evidence: PinnedEvidence;
  readonly #wire: ScopedProjectionWire;
  readonly #provider: WorkspaceProjectionProvider;

  public constructor(input: {
    readonly snapshot: Snapshot;
    readonly evidence: PinnedEvidence;
    readonly wire: ScopedProjectionWire;
    readonly provider: WorkspaceProjectionProvider;
  }) {
    this.#snapshot = input.snapshot;
    this.#evidence = input.evidence;
    this.#wire = input.wire;
    this.#provider = input.provider;
  }

  public async project(request: ScopedProjectionRequest): Promise<WorkflowCapture> {
    const control = new StructureReadBudget({
      statements: 400,
      rows: 5000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(this.#snapshot, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    assert(facts.kind === 'ready');
    const engine = SirProjection.forScopedRequest(facts.value, request, 'fixture');
    const view = this.#wire.scene(engine.scene(request));
    const digest = CanonicalIdentity.sha256(CanonicalIdentity.serialize(view));
    const result = this.#wire.result({
      kind: 'exact',
      schemaVersion: pins.version,
      view,
      scopeId: view.scopeId,
      resultId: `result:${digest}`,
      resultHandle: `${digest}.fixture`,
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    return {
      view,
      result,
      inspect: (fields) =>
        this.#inspect({ reader, facts: facts.value, view, result, control }, fields),
    };
  }

  public open(view: ScopedExactScene, label: string): Promise<WorkflowCapture> {
    const action = this.#provider.actions(view).find((candidate) => candidate.label === label);
    assert(action, label);
    return this.project(this.#wire.request(action.destination.request));
  }

  async #inspect(
    read: {
      readonly reader: InMemoryStructureFacts;
      readonly facts: VerifiedStructureFacts;
      readonly view: ScopedExactScene;
      readonly result: ReturnType<ScopedProjectionWire['result']>;
      readonly control: StructureReadBudget;
    },
    fields: WorkflowInspectionFields,
  ): Promise<WorkflowInspection> {
    const { reader, facts, view, result, control } = read;
    const request = {
      ...fields,
      schemaVersion: view.schemaVersion,
      snapshotId: this.#snapshot.snapshotId,
      sceneId: view.sceneId,
    };
    const verified = await VerifiedStructureSelection.collect(
      reader,
      facts,
      view,
      request,
      control,
    );
    assert(verified.kind === 'ready');
    const inspector = SirInspector.forStructure(verified.value, this.#evidence);
    return {
      request: this.#wire.inspectorRequest({ ...request, resultHandle: result.resultHandle }),
      response: this.#wire.inspection({ ...inspector.inspect(request), resultId: result.resultId }),
    };
  }
}

const journey = new WorkflowProjectionJourney({ snapshot, evidence, wire, provider });
const home = await journey.project(initial);
const index = await journey.open(home.view, 'Open Storage commands workflows');
const workflow = await journey.open(index.view, 'Open Write workflows');
assert(workflow.view.kind === 'graph');
assert.equal(workflow.view.edges.length, 3);
const edge = workflow.view.edges.find(
  (edge) =>
    edge.kind === 'relation' && edge.contributions.some(({ contextIds }) => contextIds.length > 0),
);
assert(edge?.kind === 'relation');
const witness = edge.contributions[0]?.witness;
assert(witness?.kind === 'qualified');
const selection = { kind: 'edge', id: edge.id } as const;
const inspections = [await workflow.inspect({ selection, section: 'overview' })];
for (const recordId of [witness.recordId, witness.orderedWitness[0]]) {
  assert(recordId);
  const citation = { kind: 'record', recordId } as const;
  const locations = await workflow.inspect({
    selection,
    section: 'evidence',
    citation,
    page: { offset: 0, limit: 20 },
  });
  assert(locations.response.section === 'evidence');
  const occurrence = locations.response.page.entries.find(({ startLine }) => startLine === 7);
  assert(occurrence);
  inspections.push(
    locations,
    await workflow.inspect({
      selection,
      section: 'source',
      citation,
      evidenceId: occurrence.id,
    }),
  );
}
assert(index.view.kind === 'graph');
const definition = index.view.nodes.find(({ label }) => label === 'Write');
assert(definition);
inspections.push(
  await index.inspect({ section: 'overview', selection: { kind: 'node', id: definition.id } }),
);
const destination = new URL('../src/golden/scoped-workflow.json', import.meta.url);
const output =
  JSON.stringify({
    initial,
    definitionId: definition.id,
    transitionEdgeId: edge.id,
    projections: [home.result, index.result, workflow.result],
    inspections,
  }) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(destination, 'utf8'), output);
else writeFileSync(destination, output);
