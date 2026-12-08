import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector } from '@narys/projection/inspector';
import type {
  ProjectionInspectionRequest,
  ScopedExactScene,
  ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';

const root = new URL('../taskboard/', import.meta.url);
const fixture = new URL('../src/taskboard/taskboard.draft4.sir.json', import.meta.url);
const snapshot = new SirSnapshotSchema().decode(readFileSync(fixture, 'utf8'));
const application = snapshot.records.find(
  (row) => row.kind === 'Application' && row.descriptiveName === 'TaskBoard Next.js application',
);
const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
assert(application && revision?.kind === 'SourceRevision');
const evidence = new PinnedEvidence(
  EvidenceRevisions.create(
    {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    },
    [],
  ),
  { read: (_origin, path) => readFileSync(new URL(path, root)) },
);
const wire = new ScopedProjectionWire();
const initial = wire.request({
  schemaVersion: pins.version,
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
    schemaVersion: pins.version,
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
let scene = await provider.load({ label: 'TaskBoard', request: initial }, signal);
async function open(label: string): Promise<void> {
  const action = provider.actions(scene).find((candidate) => candidate.label === label);
  assert(action, `Missing witnessed TaskBoard action ${label}`);
  scene = await provider.load(action.destination, signal);
}
async function inspectRecord(
  view: ScopedExactScene,
  selection: ProjectionInspectionRequest['selection'],
  recordId: string,
) {
  const binding = {
    schemaVersion: view.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: view.sceneId,
    selection,
  };
  const citation = { kind: 'record' as const, recordId };
  const locations = await provider.inspect(
    view,
    { ...binding, section: 'evidence', citation, page: { offset: 0, limit: 20 } },
    signal,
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
  const response = await provider.inspect(view, request, signal);
  assert(response.section === 'source' && response.data.status === 'verified');
  return response.data;
}

async function inspectSource(view: ScopedExactScene, label: string): Promise<void> {
  assert(view.kind === 'graph');
  const node = view.nodes.find(
    (candidate) => candidate.identity === 'primary' && candidate.label === label,
  );
  assert(node?.identity === 'primary', label);
  const selection = { kind: 'node', id: node.id } as const;
  const overview = await provider.inspect(
    view,
    {
      schemaVersion: view.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: view.sceneId,
      selection,
      section: 'overview',
    },
    signal,
  );
  assert(overview.section === 'overview' && overview.data.primary?.id === node.primaryId);
  await inspectRecord(view, selection, node.primaryId);
}

async function inspectPatch(view: ScopedExactScene) {
  assert(view.kind === 'graph');
  const patch = view.edges.find(
    (edge) =>
      edge.kind === 'relation' &&
      edge.family === 'request' &&
      edge.contributions.length === 1 &&
      snapshot.records.some(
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
    snapshotId: snapshot.snapshotId,
    sceneId: view.sceneId,
    selection: { kind: 'edge', id: patch.id },
  } as const;
  const handoff = await provider.inspect(view, { ...binding, section: 'overview' }, signal);
  assert(handoff.section === 'overview' && handoff.data.detail.kind === 'relation');
  assert.deepEqual(handoff.data.detail.contributions, [request]);
  const sending = await inspectRecord(view, binding.selection, request.sourceId);
  const receiving = await inspectRecord(view, binding.selection, request.targetId);
  assert.equal(sending.location.path, 'src/TaskBoard.tsx');
  assert.match(sending.excerpt, /method: 'PATCH'/u);
  assert.match(receiving.location.path, /tasks\/route\.ts$/u);
  assert.match(receiving.excerpt, /export async function PATCH/u);
  return patch;
}

assert(scene.schemaVersion === pins.version);
const patch = await inspectPatch(scene);

await open('Open Backend operations');
await open('Open Apply task operations implementation');
assert(scene.schemaVersion === pins.version);
await inspectSource(scene, 'PATCH');
await open('Open PATCH body');
await open('Expand Request task operations');
await open('Expand Await application service');
await open('Follow Apply task operations service');
assert(scene.schemaVersion === pins.version);
assert.equal(scene.flowInventory?.incident.kind, 'inline');
if (scene.flowInventory?.incident.kind === 'inline')
  assert.equal(scene.flowInventory.incident.ids.length, 89);

await open('Expand Process requested operations');
await open('Expand Per-operation body');
await open('Expand Missing task or invalid operation?');
await open('Expand Skip invalid operation');
assert(scene.schemaVersion === pins.version);
await inspectSource(scene, 'Continue with next operation');
await open('Expand Select operation type');
await open('Expand Register changed task');
assert(scene.schemaVersion === pins.version);
await inspectSource(scene, 'Operation cases rejoin');
await open('Expand Changes to persist?');
await open('Expand Persist changed tasks');
await open('Expand Await persistence');
assert(scene.schemaVersion === pins.version);
await inspectSource(scene, 'Save changed tasks');

const frontend = snapshot.records.find(
  (row) => row.kind === 'Application' && row.descriptiveName === 'Frontend',
);
assert(frontend);
const directInitial = wire.request({
  ...initial,
  scope: { ...initial.scope, anchor: { kind: 'record', recordId: frontend.id } },
});
const directScene = await provider.load({ label: 'Frontend', request: directInitial }, signal);
assert(directScene.schemaVersion === pins.version && directScene.kind === 'graph');
const directPatch = await inspectPatch(directScene);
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
const destination = new URL('../src/taskboard/scoped-journey.json', import.meta.url);
if (process.argv.includes('--check')) assert.equal(readFileSync(destination, 'utf8'), output);
else writeFileSync(destination, output);
