import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { SirProjection } from '@narys/projection/engine';
import type { SourceResult } from '@narys/projection/inspector-model';
import type { Edge } from '@narys/projection/model';
import type { Snapshot } from '@narys/semantic-model';
import { SirInspector } from '@narys/projection/inspector';
import {
  scopedProjectionVersion,
  type ProjectionInspectionRequest,
  type ScopedExactScene,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type { ProjectionScene } from '../fixtures/projection/contracts';
import { WorkspaceProjectionProvider } from '../fixtures/projection/workspace-provider';
import { origin, source } from './taskboard-source.mts';

const fixture = new URL('../fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url);
const snapshot = new SirSnapshotSchema().decode(readFileSync(fixture, 'utf8'));
const application = snapshot.records.find(
  (row) => row.kind === 'Application' && row.descriptiveName === 'TaskBoard Next.js application',
);
const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
assert(application && revision?.kind === 'SourceRevision');
assert.equal(revision.repositoryIdentifier, origin.repository);
assert.equal(
  revision.revisionIdentifier,
  origin.revision,
  'TaskBoard source differs from the pinned SIR',
);
const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
  read: (_origin, path) => source.get(path),
});
const wire = new ScopedProjectionWire();
assert.equal(pins.version, scopedProjectionVersion);
const initial = wire.request({
  schemaVersion: scopedProjectionVersion,
  scope: {
    snapshotId: snapshot.snapshotId,
    anchor: { kind: 'record', recordId: application.id },
    lens: 'structure',
    perspective: 'architecture',
    context: { kind: 'contextless' },
    route: [],
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
  mode: 'architecture',
  detail: 'overview',
  budget: { maxPrimary: 72, maxNodes: 144, maxEdges: 200 },
  expandedNodeIds: [],
});

const results = new Map<string, Extract<ScopedProjectionResult, { kind: 'exact' }>>();
const reads: { readonly request: unknown; readonly response: unknown }[] = [];
const provider = new WorkspaceProjectionProvider('taskboard-fixture', async (_input, options) => {
  assert.equal(typeof options?.body, 'string');
  const raw: unknown = JSON.parse(String(options?.body));
  if (typeof raw === 'object' && raw !== null && 'resultHandle' in raw) {
    const request = wire.inspectorRequest(raw);
    assert(request.section !== 'contributions');
    const { resultHandle, ...selection } = request;
    const result = results.get(resultHandle);
    assert(result);
    const projection = SirProjection.forScopedRequest(snapshot, result.view.request, 'fixture');
    projection.scene(result.view.request);
    const inspector = new SirInspector(snapshot, result.view, evidence, (set) =>
      projection.members(set),
    );
    const response = wire.inspection({
      ...inspector.inspect(selection),
      resultId: result.resultId,
    });
    reads.push({ request, response });
    return Response.json(response);
  }
  const request = wire.request(raw);
  const view = wire.scene(
    SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
  );
  const digest = CanonicalIdentity.sha256(CanonicalIdentity.serialize(view));
  const result = {
    kind: 'exact',
    schemaVersion: scopedProjectionVersion,
    view,
    scopeId: view.scopeId,
    resultId: 'result:' + digest,
    resultHandle: digest + '.fixture',
    expiresAt: Number.MAX_SAFE_INTEGER,
  } as const;
  results.set(result.resultHandle, result);
  return Response.json(wire.result(result));
});

const signal = new AbortController().signal;
class TaskBoardProjectionJourney {
  readonly #provider: WorkspaceProjectionProvider;
  readonly #snapshot: Snapshot;
  readonly #signal: AbortSignal;
  #scene: ProjectionScene;

  public constructor(input: {
    readonly provider: WorkspaceProjectionProvider;
    readonly snapshot: Snapshot;
    readonly signal: AbortSignal;
    readonly scene: ProjectionScene;
  }) {
    this.#provider = input.provider;
    this.#snapshot = input.snapshot;
    this.#signal = input.signal;
    this.#scene = input.scene;
  }

  public get scene(): ProjectionScene {
    return this.#scene;
  }

  public async open(label: string): Promise<void> {
    const action = this.#provider
      .actions(this.#scene)
      .find((candidate) => candidate.label === label);
    assert(action, `Missing witnessed TaskBoard action ${label}`);
    this.#scene = await this.#provider.load(action.destination, this.#signal);
  }
  public async inspectSource(view: ScopedExactScene, label: string): Promise<void> {
    assert(view.kind === 'graph');
    const node = view.nodes.find(
      (candidate) => candidate.identity === 'primary' && candidate.label === label,
    );
    assert(node?.identity === 'primary', label);
    const selection = { kind: 'node', id: node.id } as const;
    const overview = await this.#provider.inspect(
      view,
      {
        schemaVersion: view.schemaVersion,
        snapshotId: this.#snapshot.snapshotId,
        sceneId: view.sceneId,
        selection,
        section: 'overview',
      },
      this.#signal,
    );
    assert(overview.section === 'overview' && overview.data.primary?.id === node.primaryId);
    await this.#inspectRecord(view, selection, node.primaryId);
  }

  public async inspectPatch(view: ScopedExactScene): Promise<Extract<Edge, { kind: 'relation' }>> {
    assert(view.kind === 'graph');
    const patch = view.edges.find(
      (edge) =>
        edge.kind === 'relation' &&
        edge.family === 'request' &&
        edge.contributions.length === 1 &&
        this.#snapshot.records.some(
          (record) =>
            record.id === edge.contributions[0]?.targetId &&
            record.kind === 'Operation' &&
            record.extensions?.['backend.httpMethod']?.[0] === 'PATCH',
        ),
    );
    assert(patch?.kind === 'relation');
    const request = patch.contributions[0];
    assert(
      request?.witness.kind === 'qualified' &&
        request.witness.recordKind === 'frontend_backend_bridge.ReceiverAssessment',
    );
    const binding = {
      schemaVersion: view.schemaVersion,
      snapshotId: this.#snapshot.snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'edge', id: patch.id },
    } as const;
    const handoff = await this.#provider.inspect(
      view,
      { ...binding, section: 'overview' },
      this.#signal,
    );
    assert(handoff.section === 'overview' && handoff.data.detail.kind === 'relation');
    assert.deepEqual(handoff.data.detail.contributions, [request]);
    const sending = await this.#inspectRecord(view, binding.selection, request.sourceId);
    const receiving = await this.#inspectRecord(view, binding.selection, request.targetId);
    assert.equal(sending.location.path, 'src/TaskBoard.tsx');
    assert.match(sending.excerpt, /method: 'PATCH'/u);
    assert.match(receiving.location.path, /tasks\/route\.ts$/u);
    assert.match(receiving.excerpt, /export async function PATCH/u);
    return patch;
  }

  async #inspectRecord(
    view: ScopedExactScene,
    selection: ProjectionInspectionRequest['selection'],
    recordId: string,
  ): Promise<Extract<SourceResult, { status: 'verified' }>> {
    const binding = {
      schemaVersion: view.schemaVersion,
      snapshotId: this.#snapshot.snapshotId,
      sceneId: view.sceneId,
      selection,
    };
    const citation = { kind: 'record' as const, recordId };
    const locations = await this.#provider.inspect(
      view,
      { ...binding, section: 'evidence', citation, page: { offset: 0, limit: 20 } },
      this.#signal,
    );
    assert(locations.section === 'evidence');
    const location = locations.page.entries[0];
    assert(location);
    const request = {
      ...binding,
      section: 'source',
      citation,
      evidenceId: location.id,
    } satisfies ProjectionInspectionRequest;
    const response = await this.#provider.inspect(view, request, this.#signal);
    assert(response.section === 'source' && response.data.status === 'verified');
    return response.data;
  }
}

const journey = new TaskBoardProjectionJourney({
  provider,
  snapshot,
  signal,
  scene: await provider.load({ label: 'TaskBoard', request: initial }, signal),
});

assert(journey.scene.schemaVersion === scopedProjectionVersion);
const patch = await journey.inspectPatch(journey.scene);

await journey.open('Open Backend operations');
await journey.open('Open Apply task operations implementation');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
await journey.inspectSource(journey.scene, 'PATCH');
await journey.open('Open PATCH body');
await journey.open('Expand Request task operations');
await journey.open('Expand Await application service');
await journey.open('Follow Apply task operations service');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
assert.equal(journey.scene.flowInventory?.incident.kind, 'inline');
if (journey.scene.flowInventory?.incident.kind === 'inline')
  assert.equal(journey.scene.flowInventory.incident.ids.length, 89);

await journey.open('Expand Process requested operations');
await journey.open('Expand Per-operation body');
await journey.open('Expand Missing task or invalid operation?');
await journey.open('Expand Skip invalid operation');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
await journey.inspectSource(journey.scene, 'Continue with next operation');
await journey.open('Expand Select operation type');
await journey.open('Expand Register changed task');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
await journey.inspectSource(journey.scene, 'Operation cases rejoin');
await journey.open('Expand Changes to persist?');
await journey.open('Expand Persist changed tasks');
await journey.open('Expand Await persistence');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
await journey.inspectSource(journey.scene, 'Save changed tasks');

const frontend = snapshot.records.find(
  (row) => row.kind === 'Application' && row.descriptiveName === 'Frontend',
);
assert(frontend);
const directInitial = wire.request({
  ...initial,
  scope: { ...initial.scope, anchor: { kind: 'record', recordId: frontend.id } },
});
const directScene = await provider.load({ label: 'Frontend', request: directInitial }, signal);
assert(directScene.schemaVersion === scopedProjectionVersion && directScene.kind === 'graph');
const directPatch = await journey.inspectPatch(directScene);
const directTarget = directScene.nodes.find(({ id }) => id === directPatch.targetNodeId);
assert(directTarget?.recordKind === 'Operation');
await provider.inspect(
  directScene,
  {
    schemaVersion: directScene.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: directScene.sceneId,
    selection: { kind: 'node', id: directTarget.id },
    section: 'overview',
  },
  signal,
);

const output =
  JSON.stringify({
    initial,
    patchRequestEdgeId: patch.id,
    directInitial,
    directPatchRequestEdgeId: directPatch.id,
    projections: [...results.values()],
    inspections: reads,
  }) + '\n';
const destination = new URL('../fixtures/taskboard/scoped-journey.json', import.meta.url);
if (process.argv.includes('--check')) {
  assert.equal(readFileSync(destination, 'utf8'), output);
  console.log(
    `Verified ${results.size} TaskBoard projections and ${reads.length} inspections against ${snapshot.snapshotId}.`,
  );
} else writeFileSync(destination, output);
