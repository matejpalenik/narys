import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { MapFlow } from '@narys/ui/components/architecture-map';
import { SirProjection } from '@narys/projection/engine';
import type { SourceResult } from '@narys/projection/inspector-model';
import type { FlowQualifier, Node, PrimaryNode, RelationFamily } from '@narys/projection/model';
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
import {
  edgeEndpoints,
  requestMatches,
  type ProjectionScene,
} from '../fixtures/projection/contracts';
import { WorkspaceProjectionProvider } from '../fixtures/projection/workspace-provider';
import { oversizedSource, sourceHighlights } from './source-examples.mts';
import { prepareBranches } from './capture-branches.mts';
import { origin, source } from './taskboard-source.mts';

const historical = process.argv.includes('--historical');
const fixture = historical
  ? gunzipSync(
      readFileSync(
        new URL('../fixtures/taskboard/taskboard.missing-flow.sir.json.gz', import.meta.url),
      ),
    )
  : readFileSync(new URL('../fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url));
const snapshot = new SirSnapshotSchema().decode(fixture.toString('utf8'));
SirDraft.reconstruct(snapshot).verifyEvidence(
  { read: (_origin, path) => source.get(path) },
  origin,
  [],
);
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

  /** Select one witnessed connection without joining endpoints from different scenes. */
  public connection(
    kind: RelationFamily | FlowQualifier['transitionKind'],
    from: string,
    to: string,
    edgeId?: string,
  ) {
    const scene = this.#scene;
    assert(scene.kind === 'graph' && scene.sourceStatus === 'fixture');
    const ports = new Map(scene.ports.map((port) => [port.id, port]));
    const nodes = new Map(scene.nodes.map((node) => [node.id, node]));
    const matches = scene.edges.flatMap((edge) => {
      if (edgeId && edge.id !== edgeId) return [];
      if (
        edge.kind === 'relation' &&
        edge.family === 'invocation' &&
        !edge.contributions.every((c) => c.modality === 'declared-target')
      )
        return [];
      if ((edge.kind === 'relation' ? edge.family : edge.qualifier.transitionKind) !== kind)
        return [];
      const endpoints = edgeEndpoints(edge, ports);
      const source = nodes.get(endpoints.source);
      const target = nodes.get(endpoints.target);
      if (source?.label !== from || target?.label !== to) return [];
      return [{ edge, source, target }];
    });
    const [match] = matches;
    assert(matches.length === 1 && match, `Expected a unique ${kind} from ${from} to ${to}`);
    return match;
  }

  public async open(label: string): Promise<void> {
    const action = this.#provider
      .actions(this.#scene)
      .find((candidate) => candidate.label === label);
    assert(action, `Missing witnessed TaskBoard action ${label}`);
    this.#scene = await this.#provider.load(action.destination, this.#signal);
  }
  public async inspectSource(view: ScopedExactScene, label: string, placementId?: string) {
    assert(view.kind === 'graph');
    const node = view.nodes.find(
      (candidate) =>
        candidate.identity === 'primary' &&
        candidate.label === label &&
        (!placementId || candidate.id === placementId),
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
    const { data, request, response } = await this.#inspectRecord(view, selection, node.primaryId);
    return { node, data, request, response, detail: overview.data.detail };
  }

  public async inspectPatch(view: ScopedExactScene) {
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
    const { data: sending } = await this.#inspectRecord(view, binding.selection, request.sourceId);
    const { data: receiving } = await this.#inspectRecord(
      view,
      binding.selection,
      request.targetId,
    );
    assert.equal(sending.location.path, 'src/TaskBoard.tsx');
    assert.match(sending.excerpt, /method: 'PATCH'/u);
    assert.match(receiving.location.path, /tasks\/route\.ts$/u);
    assert.match(receiving.excerpt, /export async function PATCH/u);
    return { patch, sending, receiving };
  }

  async #inspectRecord(
    view: ScopedExactScene,
    selection: ProjectionInspectionRequest['selection'],
    recordId: string,
  ) {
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
    return { data: response.data, request, response };
  }
}

const journey = new TaskBoardProjectionJourney({
  provider,
  snapshot,
  signal,
  scene: await provider.load({ label: 'TaskBoard', request: initial }, signal),
});

assert(journey.scene.schemaVersion === scopedProjectionVersion);
assert(journey.scene.kind === 'graph');
const structure = journey.scene.nodes;
const applicationView = journey.scene;
const { patch, sending, receiving } = await journey.inspectPatch(journey.scene);
const dependency = journey.connection('dependency', 'Backend', 'Database');
const capability = journey.connection('capability', 'Backend', 'Create task');
const request = journey.connection('request', 'Frontend', 'Backend', patch.id);
const invocation = journey.connection('invocation', 'Backend', 'Authentication');

await journey.open('Open Backend operations');
assert(journey.scene.kind === 'graph' && journey.scene.request.scope.lens === 'capabilities');
const capabilities = journey.scene.nodes;
const operationsView = journey.scene;
const implementation = journey.connection('implementation', 'Create task', 'POST');
await journey.open('Open Apply task operations implementation');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
const handlerView = journey.scene;
const handler = await journey.inspectSource(handlerView, 'PATCH');
await journey.open('Open PATCH body');
const collapsedRequest = journey.scene;
await journey.open('Expand Request task operations');
const expandedRequest = journey.scene;
await journey.open('Expand Await application service');
const nestedRequest = journey.scene;
await journey.open('Follow Apply task operations service');
const serviceView = journey.scene;
assert(journey.scene.schemaVersion === scopedProjectionVersion);
assert.equal(journey.scene.flowInventory?.incident.kind, 'inline');
if (journey.scene.flowInventory?.incident.kind === 'inline')
  assert.equal(journey.scene.flowInventory.incident.ids.length, 89);

await journey.open('Expand Process requested operations');
const expandedLoop = journey.scene;
const exception = journey.connection('exception', 'Evaluation', 'ControlPoint');
await journey.open('Expand Per-operation body');
await journey.open('Expand Missing task or invalid operation?');
await journey.open('Expand Skip invalid operation');
const continuation = journey.connection('continue', 'Continue with next operation', 'ControlPoint');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
const priorTransfer = await journey.inspectSource(journey.scene, 'Continue with next operation');
await journey.open('Expand Select operation type');
await journey.open('Expand Register changed task');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
await journey.inspectSource(journey.scene, 'Operation cases rejoin');
await journey.open('Expand Changes to persist?');
await journey.open('Expand Persist changed tasks');
await journey.open('Expand Await persistence');
assert(journey.scene.schemaVersion === scopedProjectionVersion);
const serviceBranches = journey.scene;
const save = await journey.inspectSource(serviceBranches, 'Save changed tasks');
assert(save.detail.kind === 'invocation' && save.detail.resolution === 'declared-only');
assert.equal(save.detail.effectAssessment, 'not-assessed-in-this-view');
assert.equal(save.data.location.path, 'src/tasks.ts');
assert.equal(
  save.data.location.fileSha256,
  '7c2a85718d69715aef6e239ce8920ec2b348b66b38dbaf170b9c9a2a28d5f23f',
);
assert.equal(save.data.location.startLine, 88);
assert.equal(save.data.location.endLine, 88);
assert.equal(save.data.excerpt, 'this.repository.saveAll([...changedTasks.values()])');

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
const { patch: directPatch } = await journey.inspectPatch(directScene);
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

const journeyReads = reads.length;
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

// The earlier transfer recording belongs to a different scene. Inspect it again
// alongside the call without adding the extra reads to the pinned journey.
const transfer = await journey.inspectSource(journey.scene, 'Continue with next operation');
assert.equal(transfer.data.excerpt, 'continue;');
assert.equal(transfer.request.sceneId, save.request.sceneId);
assert.notEqual(transfer.node.id, save.node.id);
assert.equal(transfer.node.id, priorTransfer.node.id);
assert.equal(transfer.request.evidenceId, priorTransfer.request.evidenceId);
assert.notEqual(transfer.request.sceneId, priorTransfer.request.sceneId);

// Keep the full journey and source inspections out of the component preview.
const nodes = {
  frontend: structure.find((node) => node.identity === 'primary' && node.primaryId === frontend.id),
  application: structure.find(
    (node) => node.identity === 'primary' && node.primaryId === application.id,
  ),
  database: structure.find(
    (node) =>
      node.identity === 'primary' &&
      node.recordKind === 'DataResource' &&
      node.label === 'Database',
  ),
  reference: capabilities.find(
    (node) => node.identity === 'alias' && node.canonicalId === frontend.id,
  ),
};
for (const [name, node] of Object.entries(nodes)) assert(node, `Missing TaskBoard node: ${name}`);
const nodeDestination = new URL('../fixtures/taskboard/nodes.generated.ts', import.meta.url);
const nodeOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from the pinned TaskBoard SIR.
import type { Node } from '@narys/projection/model';

// prettier-ignore
export const nodes = ${JSON.stringify(nodes, null, 2)} as const satisfies Record<string, Node>;
`;

const connections = {
  dependency,
  capability,
  request,
  implementation,
  invocation,
  continuation,
  exception,
};
const connectionDestination = new URL(
  '../fixtures/taskboard/connections.generated.ts',
  import.meta.url,
);
const connectionOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from the pinned TaskBoard SIR.
import type { Edge, Node } from '@narys/projection/model';

// prettier-ignore
export const connections = ${JSON.stringify(connections, null, 2)} as const satisfies Record<string, { edge: Edge; source: Node; target: Node }>;
`;

const groupScenes = {
  collapsed: collapsedRequest,
  expanded: expandedRequest,
  nested: nestedRequest,
  siblings: expandedLoop,
};

function groupExample(scene: ProjectionScene, name: string) {
  assert(scene.schemaVersion === scopedProjectionVersion && scene.kind === 'graph');
  assert.equal(scene.sourceStatus, 'fixture');
  const primary = scene.nodes.filter((node): node is PrimaryNode => node.identity === 'primary');
  const roots = primary.filter((node) => !node.parentNodeId && node.label === name);
  const [root] = roots;
  assert(roots.length === 1 && root, `Expected a unique root for ${name}`);
  const nodes = [root];
  for (const parent of nodes) {
    const children = primary.filter((node) => node.parentNodeId === parent.id);
    assert.equal(children.length > 0, parent.mode === 'expanded');
    nodes.push(...children);
  }
  // Only offer transitions whose complete destination request was replayed.
  const actions = provider
    .actions(scene)
    .flatMap(({ selection, treatment, destination, label }) => {
      if (treatment !== 'inline' || selection?.kind !== 'node') return [];
      if (!nodes.some((node) => node.id === selection.id)) return [];
      const target = Object.entries(groupScenes).find(([, candidate]) =>
        requestMatches(destination.request, candidate.request),
      );
      return target ? [{ nodeId: selection.id, label, destination: target[0] }] : [];
    });
  return { sceneId: scene.sceneId, nodes, actions };
}

const requestLabel = 'Request task operations';
const groups = {
  collapsed: groupExample(groupScenes.collapsed, requestLabel),
  expanded: groupExample(groupScenes.expanded, requestLabel),
  nested: groupExample(groupScenes.nested, requestLabel),
  siblings: groupExample(groupScenes.siblings, 'Process requested operations'),
};
const groupDestination = new URL('../fixtures/taskboard/groups.generated.ts', import.meta.url);
const groupOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from the pinned TaskBoard SIR.
// ${scopedProjectionVersion} · ${snapshot.snapshotId}
import type { PrimaryNode } from '@narys/projection/model';

type Example = 'collapsed' | 'expanded' | 'nested' | 'siblings';
type GroupExample = {
  sceneId: string;
  nodes: readonly PrimaryNode[];
  actions: readonly { nodeId: string; label: string; destination: Example }[];
};

// prettier-ignore
export const groups = ${JSON.stringify(groups, null, 2)} as const satisfies Record<Example, GroupExample>;
`;

// Re-inspect the same call site with an absent file and with a changed file.
// Neither alternative reader can supply a verified excerpt for the pinned span.
function failedRead(
  view: ScopedExactScene,
  bytes: Buffer | undefined,
  expected: SourceResult['status'],
) {
  const reader = new PinnedEvidence(EvidenceRevisions.create(origin, []), { read: () => bytes });
  const projection = SirProjection.forScopedRequest(snapshot, view.request, 'fixture');
  projection.scene(view.request);
  const inspector = new SirInspector(snapshot, view, reader, (set) => projection.members(set));
  const response = wire.inspection({
    ...inspector.inspect(save.request),
    resultId: 'result:' + CanonicalIdentity.sha256(CanonicalIdentity.serialize(view)),
  });
  assert(response.section === 'source' && response.data.status === expected);
  assert.deepEqual(response.data.location, save.data.location);
  assert(!('excerpt' in response.data));
  return response.data;
}

const sources = {
  invocation: save.data,
  request: sending,
  handler: receiving,
  unavailable: failedRead(journey.scene, undefined, 'unavailable'),
  integrity: failedRead(journey.scene, Buffer.from('// changed file'), 'integrity-failure'),
  oversized: oversizedSource(wire, initial),
};
const highlights = {
  invocation: sourceHighlights(save.data),
  request: sourceHighlights(sending),
  handler: sourceHighlights(receiving),
};
const sourceDestination = new URL('../fixtures/taskboard/source.generated.ts', import.meta.url);
const sourceOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from TaskBoard and a separate size-limit SIR.
// ${scopedProjectionVersion} · TaskBoard ${snapshot.snapshotId}
import type { SourceResult } from '@narys/projection/inspector-model';

export const invocationResolution = '${save.detail.resolution}';

// prettier-ignore
export const sources = ${JSON.stringify(sources, null, 2)} as const satisfies Record<string, SourceResult>;

// prettier-ignore
export const highlights = ${JSON.stringify(highlights, null, 2)} as const;
`;

function inspectionExample(read: typeof save, view: ProjectionScene = journey.scene) {
  const { node, request } = read;
  const response = wire.inspectionResponse(read.response);
  assert(response.section === 'source' && response.selection.kind === 'node');
  assert.equal(response.selection.id, node.id);
  assert.equal(response.data.location.id, request.evidenceId);
  assert.deepEqual(response.citation, { kind: 'record', recordId: node.primaryId });
  const { resultId, scopeId, context, sourceStatus } = response;
  const expected = 'result:' + CanonicalIdentity.sha256(CanonicalIdentity.serialize(view));
  assert.equal(resultId, expected);
  assert.equal(request.sceneId, view.sceneId);
  const { data, ...binding } = response;
  return { target: { node, request, resultId, scopeId, context, sourceStatus }, binding, data };
}
const call = inspectionExample(save);
const next = inspectionExample(transfer);
const earlier = wire.inspectionResponse(priorTransfer.response);
assert(earlier.section === 'source' && earlier.resultId !== next.target.resultId);
assert.deepEqual(call.data, sources.invocation);
const inspectionDestination = new URL(
  '../fixtures/taskboard/inspection.generated.ts',
  import.meta.url,
);
const inspectionOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from one issued TaskBoard scene.
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import { sources } from './source.generated';

// prettier-ignore
export const targets = ${JSON.stringify({ invocation: call.target, transfer: next.target }, null, 2)} as const;

// prettier-ignore
export const responses = {
  invocation: { ...${JSON.stringify(call.binding, null, 2)}, data: sources.invocation },
  transfer: ${JSON.stringify({ ...next.binding, data: next.data }, null, 2)},
} as const satisfies Record<keyof typeof targets, ScopedInspectorResponse>;

// prettier-ignore
export const transferHighlights = ${JSON.stringify(sourceHighlights(transfer.data))} as const;

// The same transfer and span in a different issued scene must be rejected.
// prettier-ignore
export const earlierTransfer = ${JSON.stringify(earlier, null, 2)} as const satisfies ScopedInspectorResponse;
`;

// Take the persistence branch directly. Opening the operation loop would issue
// different scenes and the inspector response from that route cannot be reused.
const recordedCount = results.size;
const inspectionReads = reads.length - journeyReads;
const persistence = new TaskBoardProjectionJourney({
  provider,
  snapshot,
  signal,
  scene: serviceView,
});
await persistence.open('Expand Changes to persist?');
const changesView = persistence.scene;
await persistence.open('Expand Persist changed tasks');
const persistView = persistence.scene;
await persistence.open('Expand Await persistence');
const writeView = persistence.scene;
assert(writeView.schemaVersion === scopedProjectionVersion);
const write = await persistence.inspectSource(writeView, 'Save changed tasks');
const writeInspection = inspectionExample(write, writeView);
const handlerInspection = inspectionExample(handler, handlerView);
assert.notEqual(write.request.sceneId, save.request.sceneId);
assert.deepEqual(write.data, sources.invocation);
assert.deepEqual(handler.data, sources.handler);
assert(write.detail.kind === 'invocation' && write.detail.resolution === save.detail.resolution);

function chain(view: ProjectionScene, names: string[], families: RelationFamily[]) {
  assert(view.kind === 'graph');
  const nodes = names.map((name) => {
    const matches = view.nodes.filter((node) => node.label === name);
    const [node] = matches;
    assert(matches.length === 1 && node);
    return node;
  });
  const edges = families.map((family, i) => {
    const matches = view.edges.filter(
      (edge) =>
        edge.kind === 'relation' &&
        edge.family === family &&
        edge.sourceNodeId === nodes[i]?.id &&
        edge.targetNodeId === nodes[i + 1]?.id &&
        (family !== 'invocation' ||
          edge.contributions.every((c) => c.modality === 'declared-target')) &&
        (family !== 'request' || edge.id === patch.id),
    );
    const [edge] = matches;
    assert(matches.length === 1 && edge?.kind === 'relation');
    return edge;
  });
  assert.equal(nodes.length, edges.length + 1);
  return { view, nodes, edges };
}

function branch(view: ProjectionScene, root: string) {
  return { view, nodes: groupExample(view, root).nodes, edges: [] };
}

// Show just the selected branch. The count on the canvas includes the other
// placements in the scene, such as control points on sibling paths.
function ancestry(nodes: readonly Node[], focusId: string) {
  const path: PrimaryNode[] = [];
  let id: string | undefined = focusId;
  while (id) {
    const node = nodes.find((candidate) => candidate.id === id);
    assert(node?.identity === 'primary' && !path.includes(node));
    path.unshift(node);
    id = node.parentNodeId;
  }
  return path;
}

const route = [
  chain(applicationView, ['Frontend', 'Backend', 'Database'], ['request', 'dependency']),
  chain(
    operationsView,
    ['Backend', 'Apply task operations', 'PATCH'],
    ['capability', 'implementation'],
  ),
  chain(
    handlerView,
    ['Apply task operations', 'PATCH', 'execute'],
    ['implementation', 'invocation'],
  ),
  ...[collapsedRequest, expandedRequest, nestedRequest].map((view) => branch(view, requestLabel)),
  ...[serviceView, changesView, persistView, writeView].map((view) =>
    branch(view, 'Changes to persist?'),
  ),
];
const steps = route.map(({ view, nodes, edges }, index) => {
  assert(view.schemaVersion === scopedProjectionVersion && view.kind === 'graph');
  assert.equal(view.request.scope.snapshotId, snapshot.snapshotId);
  const collapses = provider
    .actions(view)
    .flatMap(({ selection, treatment, destination, label }) => {
      if (treatment !== 'inline' || selection?.kind !== 'node') return [];
      if (
        !nodes.some(
          (n) => n.id === selection.id && n.identity === 'primary' && n.mode === 'expanded',
        )
      )
        return [];
      const previous = route
        .slice(0, index)
        .find(({ view }) => requestMatches(destination.request, view.request));
      assert(previous, 'Expected a recorded destination for ' + label);
      return [{ nodeId: selection.id, label, destination: previous.view.sceneId }];
    });
  const step = { sceneId: view.sceneId, totalNodes: view.nodes.length, edges, collapses };
  const next = route[index + 1];
  if (!next) {
    return { ...step, nodes: ancestry(nodes, write.node.id), focusId: write.node.id };
  }
  const actions = provider
    .actions(view)
    .filter(
      (action) =>
        !action.requiresChoice &&
        action.selection?.kind === 'node' &&
        nodes.some((node) => node.id === action.selection?.id) &&
        requestMatches(action.destination.request, next.view.request),
    );
  const [action] = actions;
  assert(
    actions.length === 1 && action?.selection && action.treatment,
    'Expected one recorded transition at step ' + index,
  );
  const focusId = action.selection.id;
  if (view === handlerView) assert.equal(focusId, handler.node.id);
  const path = edges.length ? nodes : ancestry(nodes, focusId);
  return {
    ...step,
    nodes: path,
    focusId,
    action: { label: action.label, treatment: action.treatment, destination: next.view.sceneId },
  };
});
const explorationDestination = new URL(
  '../fixtures/taskboard/exploration.generated.ts',
  import.meta.url,
);
const explorationOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from the pinned TaskBoard SIR.
// ${scopedProjectionVersion} · ${snapshot.snapshotId}
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { ExplorationStep } from '@narys/ui/components/architecture-explorer';
import type { InspectionTarget } from '@narys/ui/components/contextual-inspection';
import { sources } from './source.generated';

// prettier-ignore
export const steps = ${JSON.stringify(steps, null, 2)} as const satisfies readonly ExplorationStep[];

// prettier-ignore
export const inspections = ${JSON.stringify({ handler: handlerInspection.target, invocation: writeInspection.target }, null, 2)} as const satisfies Record<string, InspectionTarget>;

// prettier-ignore
export const evidence = {
  handler: { ...${JSON.stringify(handlerInspection.binding, null, 2)}, data: sources.handler },
  invocation: { ...${JSON.stringify(writeInspection.binding, null, 2)}, data: sources.invocation },
} as const satisfies Record<keyof typeof inspections, ScopedInspectorResponse>;
`;

// The map keeps the application scene mounted. Each opened scope still has
// its own result, even when two scopes refer to the same primary record.
const guidedProjections = results.size - recordedCount;
const guidedReads = reads.length - journeyReads - inspectionReads;
type MapItem = {
  node: PrimaryNode;
  label?: string;
  detail?: string;
  children?: MapItem[];
  flow?: MapFlow;
  branch?: { regionId: string; steps: MapItem[]; summary?: MapItem };
};
type MapLink = {
  source: string;
  target: string;
  pattern: 'dotted' | 'dashed';
  label: string;
  summary?: string;
  overview?: string;
  witnesses: string[];
};
const mapReads: Extract<
  ReturnType<ScopedProjectionWire['inspectionResponse']>,
  { section: 'source' }
>[] = [];
const { labels } = await prepareBranches(snapshot, source);
const titles = new Map<string, string>();
class TaskBoardMap {
  private constructor() {}
  public static primary(view: ProjectionScene, label: string) {
    assert(view.kind === 'graph' && view.sourceStatus === 'fixture');
    const matches = view.nodes.filter((n) => n.identity === 'primary' && n.label === label);
    const [node] = matches;
    assert(matches.length === 1 && node?.identity === 'primary', label);
    return node;
  }

  public static async follow(scene: ProjectionScene, ...actions: string[]) {
    const path = new TaskBoardProjectionJourney({ provider, snapshot, signal, scene });
    for (const label of actions) {
      const choices = provider.actions(path.scene).filter((action) => action.label === label);
      assert(choices.length === 1 && !choices[0]?.requiresChoice, label);
      await path.open(label);
    }
    const view = path.scene;
    assert(view.schemaVersion === scopedProjectionVersion && view.kind === 'graph');
    assert.equal(view.request.scope.snapshotId, snapshot.snapshotId);
    return view;
  }

  public static async reveal(view: ScopedExactScene, recordId: string) {
    // Several activities can be called "Assignment". Follow the selected placement by ID.
    let scene = view;
    for (;;) {
      assert(scene.kind === 'graph');
      const owner = scene.nodes.find(
        (n) =>
          n.identity === 'primary' &&
          n.represented.kind === 'inline' &&
          n.represented.ids.includes(recordId) &&
          (n.primaryId === recordId || n.mode === 'collapsed'),
      );
      assert(owner?.identity === 'primary', recordId);
      if (owner.primaryId === recordId) return { view: scene, node: owner };
      const next = provider
        .actions(scene)
        .find((a) => a.selection?.id === owner.id && a.treatment === 'inline');
      assert(next && !next.requiresChoice);
      const expanded = await provider.load(next.destination, signal);
      assert(
        expanded.schemaVersion === scopedProjectionVersion &&
          expanded.request.expandedNodeIds.length > scene.request.expandedNodeIds.length,
      );
      scene = expanded;
    }
  }

  public static async statements(
    view: ScopedExactScene,
    lines: readonly number[],
    parentId?: string,
  ) {
    assert(view.kind === 'graph');
    const statements = view.nodes
      .flatMap((node) => {
        if (
          node.identity !== 'primary' ||
          node.parentNodeId !== parentId ||
          node.kind === 'ControlPoint'
        )
          return [];
        const record = snapshot.records.find((r) => r.id === node.primaryId);
        assert(record && 'placement' in record && record.placement?.kind === 'child');
        return [{ node, order: record.placement.sourceOrder }];
      })
      .sort((a, b) => a.order - b.order);
    assert.equal(statements.length, lines.length);
    const items: MapItem[] = [];
    for (const [index, { node }] of statements.entries()) {
      assert.equal(index + 1, statements[index]?.order);
      const binding = await this.mapSource(view, node);
      assert.equal(binding.startLine, lines[index]);
      inspections[node.id] = binding;
      items.push({ node, label: titles.get(node.id) ?? node.label });
    }
    return items;
  }
  // Keep the entire canonical cut. Rendering hides internal and exceptional steps,
  // but must never synthesize a continuation from lexical order.
  public static controlFlow(view: ScopedExactScene, items: MapItem[]): MapFlow {
    assert(view.kind === 'graph' && view.request.scope.anchor.kind === 'record');
    const anchor = view.request.scope.anchor.recordId;
    const nodes = new Map(view.nodes.map((node) => [node.id, node]));
    const owners = new Map<string, string>();
    const displayed: MapItem[] = [];
    const coverage = view.coverage.find((c) => c.subjectId === anchor && c.analysis === 'behavior');
    const cut = view.flowInventory;
    assert(
      coverage &&
        cut?.incident.kind === 'inline' &&
        cut.hiddenInternal.kind === 'inline' &&
        cut.omitted.kind === 'inline' &&
        cut.omitted.ids.length === 0,
    );
    const ports = new Map(view.ports.map((p) => [p.id, p]));
    const edges = view.edges.filter((edge) => edge.kind === 'control-flow');
    const projected = new Map(edges.map((edge) => [edge.transitionId, edge]));
    const hidden = new Set(cut.hiddenInternal.ids);
    const records = new Map(snapshot.records.map((record) => [String(record.id), record]));
    const inventory = cut.incident.ids.map((id) => {
      const record = records.get(id);
      assert(
        record?.kind === 'ControlFlowTransition' &&
          record.ownerId === anchor &&
          record.evidenceIds.length,
      );
      const {
        sourceId,
        targetId,
        transitionKind,
        evidenceIds,
        guardId,
        caseExpression,
        contextId,
        cleanup,
      } = record;
      const qualifier = {
        transitionKind,
        ...(guardId && { guardId }),
        ...(caseExpression && { caseExpression }),
        ...(contextId && { contextId }),
        ...(cleanup && { cleanup }),
      };
      const edge = projected.get(id);
      if (edge) {
        assert(!hidden.has(id) && edge.ownerId === anchor);
        assert.equal(ports.get(edge.sourcePortId)?.endpointId, sourceId);
        assert.equal(ports.get(edge.targetPortId)?.endpointId, targetId);
        assert.deepEqual(edge.qualifier, qualifier);
      } else assert(hidden.has(id));
      return {
        id,
        sourceId,
        targetId,
        ...qualifier,
        evidenceIds,
        ...(edge && { edgeId: edge.id }),
      };
    });
    assert.equal(inventory.length, edges.length + hidden.size);
    const limitations = view.coverage
      .filter((c) => c.gapIds.length > 0)
      .map((entry) => {
        const subject = records.get(entry.subjectId);
        assert(subject);
        return { ...entry, subjectKind: subject.kind };
      });
    // Fold an entry point only when its own normal transfer establishes the displayed target.
    function bindEntry(region: PrimaryNode, candidates: MapItem[]) {
      const entry = inventory.find(({ sourceId, transitionKind }) => {
        const point = records.get(sourceId);
        return (
          point?.kind === 'ControlPoint' &&
          point.pointKind === 'entry' &&
          point.regionId === region.primaryId &&
          transitionKind === 'normal'
        );
      });
      if (!entry) {
        assert.equal(coverage?.status, 'partial');
        return;
      }
      const target = candidates.find(
        (item) =>
          item.node.represented.kind === 'inline' &&
          item.node.represented.ids.includes(entry.targetId),
      );
      assert(target, region.label);
      owners.set(region.id, target.node.id);
    }
    function bind(item: MapItem) {
      displayed.push(item);
      const { node, branch } = item;
      assert(nodes.has(node.id), node.label);
      owners.set(node.id, node.id);
      if (branch) {
        const region = nodes.get(branch.regionId);
        assert(region?.identity === 'primary' && region.parentNodeId === node.id);
        bindEntry(region, branch.steps);
        branch.steps.forEach(bind);
      }
      if (node.kind === 'Loop' || node.kind === 'Selection')
        item.children?.forEach((child) => {
          if (node.kind === 'Selection') {
            const parent = child.node.parentNodeId && nodes.get(child.node.parentNodeId);
            assert(
              parent &&
                parent.identity === 'primary' &&
                parent.kind === 'BranchRegion' &&
                parent.parentNodeId === node.id,
            );
            bindEntry(parent, [child]);
          }
          bind(child);
        });
    }
    items.forEach(bind);
    function owner(id: string): string | undefined {
      const explicit = owners.get(id);
      if (explicit) return explicit;
      const hidden = nodes.get(id);
      assert(hidden?.identity === 'primary');
      if (hidden.parentNodeId) return owner(hidden.parentNodeId);
      assert.equal(hidden.kind, 'ControlPoint');
      return undefined;
    }
    const transitions: MapFlow['transitions'][number][] = [];
    for (const edge of edges) {
      const { transitionKind: kind, caseExpression } = edge.qualifier;
      if (kind === 'exception') continue;
      const endpoints = edgeEndpoints(edge, ports);
      const source = owner(endpoints.source);
      const target = owner(endpoints.target);
      if (!source || !target || source === target) continue;
      transitions.push({
        source,
        target,
        kind,
        ...(caseExpression && { caseExpression }),
        witness: edge.transitionId,
      });
    }

    const flow = { sceneId: view.sceneId, coverage, limitations, inventory, transitions };
    if (!inventory.length) {
      assert(coverage.status === 'partial' && coverage.gapIds.length);
      return flow;
    }
    for (const { node, branch } of displayed) {
      const outgoing = transitions.filter((edge) => edge.source === node.id);
      if (node.kind === 'Decision') {
        assert(
          branch &&
            outgoing.some((e) => e.kind === 'true' && e.target === branch.steps[0]?.node.id),
        );
        assert(
          outgoing.some((e) => e.kind === 'false') &&
            outgoing.every((e) => e.kind === 'true' || e.kind === 'false'),
        );
      } else if (
        node.recordKind === 'Return' ||
        node.recordKind === 'Throw' ||
        node.kind === 'ControlPoint'
      ) {
        assert.equal(outgoing.length, 0);
      } else assert(outgoing.length, node.label);
    }
    return flow;
  }

  public static async implementation(view: ScopedExactScene, lines: readonly number[]) {
    const children = await this.statements(view, lines);
    let expanded = view;
    for (const step of children) {
      if (step.node.kind !== 'Decision') continue;
      const decision = snapshot.records.find((r) => r.id === step.node.primaryId);
      assert(decision?.kind === 'Decision');
      const condition = snapshot.records.find((r) => r.id === decision.guardId);
      assert(condition?.kind === 'GuardCondition');
      const regions = snapshot.records.filter(
        (r) =>
          r.kind === 'BranchRegion' &&
          r.placement?.kind === 'child' &&
          r.placement.parentId === decision.id,
      );
      const [region] = regions;
      assert(
        regions.length === 1 && region?.kind === 'BranchRegion' && region.branchKind === 'true',
      );
      const exits = snapshot.records.filter(
        (r) =>
          (r.kind === 'Return' || r.kind === 'Throw') &&
          r.placement?.kind === 'child' &&
          r.placement.parentId === region.id,
      );
      const [exit] = exits;
      assert(exits.length === 1 && exit);
      const result = await this.reveal(expanded, exit.id);
      expanded = result.view;
      const node = result.node;
      assert(node.parentNodeId);
      inspections[node.id] = await this.mapSource(expanded, node);
      assert(condition.guardExpression);
      const label = titles.get(node.id) ?? node.label;
      step.branch = { regionId: node.parentNodeId, steps: [{ node, label }] };
    }
    if (children.at(-1)?.branch) {
      // The client createTask handler ends without an explicit return.
      assert(expanded.kind === 'graph');
      const exit = expanded.nodes.find((n) => {
        if (n.identity !== 'primary' || n.kind !== 'ControlPoint') return false;
        const point = snapshot.records.find((r) => r.id === n.primaryId);
        return point?.kind === 'ControlPoint' && point.pointKind === 'exit';
      });
      assert(exit?.identity === 'primary');
      const point = snapshot.records.find((row) => row.id === exit.primaryId);
      assert(point?.kind === 'ControlPoint');
      children.push({ node: exit, label: labels.boundary(exit, point) ?? exit.label });
    }
    return { children, flow: this.controlFlow(expanded, children) };
  }

  public static async mapSource(view: ScopedExactScene, node: PrimaryNode | string) {
    const read =
      typeof node === 'string'
        ? await journey.inspectSource(view, node)
        : await journey.inspectSource(view, node.label, node.id);
    return this.#sourceBinding(view, read);
  }

  static #sourceBinding(view: ScopedExactScene, read: typeof save) {
    const { target, binding, data } = inspectionExample(read, view);
    if (data.location.id === sources.invocation.location.id)
      assert.deepEqual(data, sources.invocation);
    const response = { ...binding, data };
    mapReads.push(response);
    const title = labels.project(target, response);
    if (title) titles.set(target.node.id, title);
    const { path, startLine } = data.location;
    return {
      target,
      path,
      startLine,
      highlights: sourceHighlights(read.data),
      ...(read.detail.kind === 'invocation' && { invocationResolution: read.detail.resolution }),
    };
  }

  static async #serviceState(scene: ScopedExactScene, persist: boolean) {
    const view = persist
      ? await this.follow(
          scene,
          'Expand ' + afterName,
          'Expand Persist changed tasks',
          'Expand Await persistence',
        )
      : scene;
    if (persist && scene !== serviceView) {
      const reversed = await this.follow(
        writeView,
        'Expand ' + loopName,
        'Expand Per-operation body',
        ...(scene === branches ? ['Expand ' + guardName, 'Expand Skip invalid operation'] : []),
      );
      assert.equal(reversed.sceneId, view.sceneId, 'Branch order must reach the same projection');
    }
    const transfer =
      this.primary(view, loopName).mode === 'expanded' &&
      this.primary(view, guardName).mode === 'expanded'
        ? await this.mapSource(view, priorTransfer.node.label)
        : null;
    const save = persist ? await this.mapSource(view, write.node.label) : null;
    if (save) {
      assert.equal(save.invocationResolution, 'declared-only');
      assert.equal(save.target.request.evidenceId, write.request.evidenceId);
    }
    if (transfer)
      assert.equal(transfer.target.request.evidenceId, priorTransfer.request.evidenceId);
    return { sceneId: view.sceneId, transfer, save };
  }

  public static async withPersistence(view: ScopedExactScene) {
    return {
      closed: await this.#serviceState(view, false),
      open: await this.#serviceState(view, true),
    };
  }
}

const loopName = 'Process requested operations';
const guardName = 'Missing task or invalid operation?';
const afterName = 'Changes to persist?';
const loopRead = await journey.inspectSource(serviceView, loopName);
const loopHeader = loopRead.data.excerpt.split('\n')[0]?.trim();
assert.equal(loopHeader, 'for (const operation of command.operations) {');
const body = await TaskBoardMap.follow(
  serviceView,
  'Expand ' + loopName,
  'Expand Per-operation body',
);
const branches = await TaskBoardMap.follow(
  body,
  'Expand ' + guardName,
  'Expand Skip invalid operation',
);
const decision = TaskBoardMap.primary(branches, guardName);
const skip = TaskBoardMap.primary(branches, 'Skip invalid operation');
const selection = TaskBoardMap.primary(branches, 'Select operation type');
assert.equal(decision.parentNodeId, TaskBoardMap.primary(branches, 'Per-operation body').id);
assert.equal(skip.parentNodeId, decision.id);
assert.equal(priorTransfer.node.parentNodeId, skip.id);
assert.equal(selection.parentNodeId, decision.parentNodeId);
assert.equal(TaskBoardMap.primary(branches, afterName).parentNodeId, undefined);
assert.equal(branches.sceneId, priorTransfer.request.sceneId);
const ports = new Map(branches.ports.map((port) => [port.id, port]));
const flow = branches.edges.flatMap((edge) => {
  if (edge.kind !== 'control-flow') return [];
  const endpoints = edgeEndpoints(edge, ports);
  return [{ ...endpoints, transition: edge.qualifier.transitionKind }];
});
const parents = new Map(
  branches.nodes.flatMap((n) =>
    n.identity === 'primary' ? [[n.id, n.parentNodeId] as const] : [],
  ),
);
const decisionFlow = flow.filter(({ source }) => parents.get(source) === decision.id);
assert(
  decisionFlow.some(
    ({ target, transition }) => transition === 'true' && parents.get(target) === skip.id,
  ),
);
assert(
  decisionFlow.some(({ target, transition }) => transition === 'false' && target === selection.id),
);
const loopId = TaskBoardMap.primary(branches, loopName).id;
assert(
  flow.some(
    ({ source, target, transition }) =>
      source === priorTransfer.node.id &&
      transition === 'continue' &&
      parents.get(target) === loopId,
  ),
);

const inspections: Record<string, Awaited<ReturnType<typeof TaskBoardMap.mapSource>>> = {};
const links: MapLink[] = [];
const client = TaskBoardMap.primary(applicationView, 'Frontend');
const backend = TaskBoardMap.primary(applicationView, 'Backend');
const authentication = TaskBoardMap.primary(applicationView, 'Authentication');
const database = TaskBoardMap.primary(applicationView, 'Database');
const dbView = await TaskBoardMap.follow(applicationView, 'Expand Database');
assert(dbView.kind === 'graph' && dbView.sourceStatus === 'fixture');
const tableNodes = new Map(
  dbView.nodes.flatMap((node) =>
    node.identity === 'primary' &&
    node.parentNodeId === database.id &&
    node.recordKind === 'sql_database.Table'
      ? [[node.primaryId, node] as const]
      : [],
  ),
);
const tables = snapshot.records.flatMap((record) => {
  const node = tableNodes.get(record.id);
  return node ? [{ node }] : [];
});
assert.equal(tables.length, 5);

const authDatabase = chain(applicationView, ['Authentication', 'Database'], ['dependency'])
  .edges[0];
assert(authDatabase && dependency.edge.kind === 'relation');
links.push({
  source: authentication.id,
  target: database.id,
  pattern: 'dotted',
  label: 'Dependency',
  witnesses: [authDatabase.id],
});

async function neighbouringOperation(
  scope: ScopedExactScene,
  root: PrimaryNode,
  label: string,
  method: string,
  lines: readonly number[],
) {
  const view = await TaskBoardMap.follow(scope, 'Open ' + label + ' implementation');
  const op = TaskBoardMap.primary(scope, label);
  const capability = chain(scope, [root.label, label], ['capability']).edges[0];
  const implementation = chain(view, [label, method], ['implementation']).edges[0];
  const handler = TaskBoardMap.primary(view, method);
  assert(
    capability && capability.targetNodeId === op.id && implementation?.targetNodeId === handler.id,
  );
  assert.equal(op.primaryId, TaskBoardMap.primary(view, label).primaryId);
  inspections[op.id] = await TaskBoardMap.mapSource(view, handler);
  const body = await TaskBoardMap.follow(view, 'Open ' + method + ' body');
  const sequence = await TaskBoardMap.implementation(body, lines);
  return { item: { node: op, ...sequence }, handler, implementation };
}
const authView = await TaskBoardMap.follow(applicationView, 'Open Authentication operations');
const session = await neighbouringOperation(
  authView,
  authentication,
  'Resolve session',
  'resolveSession',
  [7, 8, 9, 12],
);
const access = await neighbouringOperation(
  authView,
  authentication,
  'Check project access',
  'mayEdit',
  [16, 19],
);
const frontendView = await TaskBoardMap.follow(applicationView, 'Open Frontend operations');

const loopItems = await TaskBoardMap.statements(body, [68, 69, 74, 83, 84], decision.parentNodeId);
const guardItem = loopItems.find((x) => x.node.id === decision.id);
const selectionItem = loopItems.find((x) => x.node.id === selection.id);
assert(guardItem && selectionItem);
const skipItems = await TaskBoardMap.statements(branches, [70, 71], skip.id);
const branchTitle = labels.branchSummary(
  decision.primaryId,
  skip.primaryId,
  skipItems.map((item) => item.node.primaryId),
);
guardItem.branch = {
  regionId: skip.id,
  summary: { node: skip, label: branchTitle ?? skip.label },
  steps: skipItems,
};
let cases = serviceBranches;
selectionItem.children = [];
const dispatch = snapshot.records.find((r) => r.id === selection.primaryId);
assert(dispatch?.kind === 'MultiWaySelection');
for (const line of [76, 79]) {
  const [site, ...other] = snapshot.records.filter((row) => {
    if (row.kind !== 'CallSite' || row.ownerId !== dispatch.ownerId) return false;
    const span = snapshot.records.find((r) => r.id === row.evidenceIds[0]);
    return span?.kind === 'SourceSpan' && span.startLine === line;
  });
  assert(site && !other.length);
  const target = await TaskBoardMap.reveal(cases, site.id);
  cases = target.view;
  const read = await TaskBoardMap.mapSource(target.view, target.node);
  assert.equal(read.startLine, line);
  inspections[target.node.id] = read;
  selectionItem.children.push({
    node: target.node,
    label: titles.get(target.node.id) ?? target.node.label,
  });
}
const clients = [
  await neighbouringOperation(
    frontendView,
    client,
    'View project tasks',
    'listTasks',
    [10, 13, 14],
  ),
  await neighbouringOperation(frontendView, client, 'Create a task', 'createTask', [18, 23]),
  await neighbouringOperation(
    frontendView,
    client,
    'Complete or reopen tasks',
    'submitOperations',
    [30, 35, 36],
  ),
];
const operationSpecs = [
  {
    label: 'Retrieve project tasks',
    method: 'GET',
    callee: 'list',
    repository: 'findByProjectId',
    steps: [37, 38, 39, 40, 41],
    service: [48, 49],
  },
  {
    label: 'Create task',
    method: 'POST',
    callee: 'create',
    repository: 'create',
    steps: [45, 46, 47, 48, 49, 50, 58],
    service: [53, 54],
  },
  {
    label: 'Apply task operations',
    method: 'PATCH',
    callee: 'execute',
    repository: 'findByProjectId',
    steps: [62, 63, 65, 66, 68, 69, 71, 72],
    service: [62, 63, 64, 65, 67, 87, 91],
  },
] as const;

function containing(items: readonly MapItem[], recordId: string) {
  const found = items.filter(
    ({ node }) => node.represented.kind === 'inline' && node.represented.ids.includes(recordId),
  );
  assert(found.length === 1 && found[0], recordId);
  return found[0];
}

function repositoryLink(
  node: PrimaryNode,
  site: PrimaryNode,
  method: string,
  caption: string,
  via: string,
) {
  const targets = site.navigation.filter((n) => n.kind === 'follow-reference');
  const [follow] = targets;
  assert(targets.length === 1 && follow && follow.supportIds.length);
  const member = snapshot.records.find((r) => r.id === follow.targetId);
  assert(member?.kind === 'Callable' && member.callableName === method);
  const membership = snapshot.associations.find(
    (a) => a.kind === 'StructuralPart' && a.targetId === member.id && a.sourceId === repository?.id,
  );
  assert(membership);
  const call = snapshot.records.find((r) => r.id === site.primaryId);
  assert(call?.kind === 'CallSite');
  for (const id of follow.supportIds) {
    const binding = snapshot.records.find((r) => r.id === id);
    assert(
      binding?.kind === 'TargetBinding' &&
        binding.bindingLevel === 'declared' &&
        binding.referenceId === call.targetReferenceId &&
        binding.callableId === member.id &&
        call.applicableBindingIds.includes(binding.id),
    );
  }
  // These are summaries of a declared repository call and a component dependency.
  // They do not assert which concrete method ran or which rows were changed.
  links.push({
    source: node.id,
    target: database.id,
    label: caption,
    pattern: 'dotted',
    summary: 'May read / save',
    overview: 'Task storage',
    witnesses: [
      via,
      site.primaryId,
      ...follow.supportIds,
      member.id,
      membership.id,
      dependency.edge.id,
    ],
  });
}
const repository = snapshot.records.find(
  (r) => r.kind === 'InterfaceDeclaration' && r.descriptiveName === 'TaskRepository',
);
assert(repository);
const routeSource = source.get(handler.data.location.path)?.toString();
assert(
  routeSource?.includes('const repository = new SqliteTaskRepository(database);') &&
    routeSource.includes('new TaskQueries(repository)') &&
    routeSource.includes('new ApplyTaskOperationsService(repository)'),
);
const operations: MapItem[] = [];
for (const spec of operationSpecs) {
  const { label, method } = spec;
  const view = await TaskBoardMap.follow(operationsView, 'Open ' + label + ' implementation');
  const operation = TaskBoardMap.primary(operationsView, label);
  const implementation = chain(view, [label, method], ['implementation']).edges[0];
  const handler = TaskBoardMap.primary(view, method);
  assert(
    implementation &&
      implementation.targetNodeId === handler.id &&
      TaskBoardMap.primary(view, label).primaryId === operation.primaryId,
  );
  const requests = applicationView.edges.filter(
    (e) =>
      e.kind === 'relation' &&
      e.family === 'request' &&
      e.contributions.some((c) => c.targetId === operation.primaryId),
  );
  const [request] = requests;
  assert(
    requests.length === 1 &&
      request?.kind === 'relation' &&
      request.sourceNodeId === client.id &&
      request.targetNodeId === backend.id,
  );
  const proof = request.contributions[0]?.witness;
  assert(
    proof?.kind === 'qualified' &&
      proof.recordKind === 'frontend_backend_bridge.ReceiverAssessment' &&
      proof.orderedWitness.includes(handler.primaryId),
  );
  const sender = clients.find((c) => proof.orderedWitness.includes(c.handler.primaryId));
  assert(sender);
  const send = sender.item.children[0];
  assert(
    send &&
      send.node.represented.kind === 'inline' &&
      send.node.represented.ids.some((id) => proof.orderedWitness.includes(id)),
  );
  links.push({
    source: send.node.id,
    target: operation.id,
    label: method,
    pattern: 'dashed',
    summary: '3 requests',
    witnesses: [request.id, ...proof.orderedWitness, sender.implementation.id, implementation.id],
  });
  inspections[operation.id] = await TaskBoardMap.mapSource(view, handler);
  const route = await TaskBoardMap.follow(view, 'Open ' + method + ' body');
  const { children: steps, flow } = await TaskBoardMap.implementation(route, spec.steps);
  for (const auth of [session, access]) {
    const call = chain(view, [method, auth.handler.label], ['invocation']).edges[0];
    const contribution = call?.contributions[0];
    assert(
      call &&
        contribution?.targetId === auth.handler.primaryId &&
        contribution.witness.kind === 'binding',
    );
    const from = containing(steps, contribution.witness.callSiteId);
    links.push({
      source: from.node.id,
      target: auth.item.node.id,
      label: auth === session ? 'Session' : 'Access',
      pattern: 'dashed',
      summary: 'Session & access',
      witnesses: [
        call.id,
        contribution.witness.callSiteId,
        ...contribution.witness.bindingIds,
        auth.implementation.id,
      ],
    });
  }
  const invoke = chain(view, [method, spec.callee], ['invocation']).edges[0];
  const binding = invoke?.contributions[0];
  assert(invoke && binding?.witness.kind === 'binding');
  const call = await TaskBoardMap.reveal(route, binding.witness.callSiteId);
  const service = await TaskBoardMap.follow(call.view, 'Follow ' + call.node.label);
  assert(
    service.request.scope.anchor.kind === 'record' &&
      service.request.scope.anchor.recordId === binding.targetId,
  );
  const serviceSteps = await TaskBoardMap.statements(service, spec.service);
  const first = serviceSteps[0];
  assert(first);
  const record = snapshot.records.find(
    (r) =>
      r.kind === 'CallSite' &&
      r.callerId === binding.targetId &&
      first.node.represented.kind === 'inline' &&
      first.node.represented.ids.includes(r.id),
  );
  assert(record);
  const repoCall = await TaskBoardMap.reveal(service, record.id);
  repositoryLink(
    first.node,
    repoCall.node,
    spec.repository,
    method === 'POST' ? 'May create' : 'May read',
    invoke.id,
  );
  if (method === 'PATCH') {
    assert.equal(service.sceneId, serviceView.sceneId);
    const loop = serviceSteps.find((x) => x.node.id === loopId);
    const after = serviceSteps.find(
      (x) => x.node.id === TaskBoardMap.primary(serviceView, afterName).id,
    );
    assert(loop && after);
    loop.children = loopItems;
    const persist = TaskBoardMap.primary(writeView, 'Persist changed tasks');
    after.branch = {
      regionId: persist.id,
      summary: { node: persist },
      steps: [
        {
          node: write.node,
          label:
            labels.project(writeInspection.target, {
              ...writeInspection.binding,
              data: writeInspection.data,
            }) ?? write.node.label,
        },
      ],
    };
    repositoryLink(write.node, write.node, 'saveAll', 'May save', invoke.id);
  }
  const step = containing(steps, call.node.primaryId);
  step.children = serviceSteps;
  step.flow = TaskBoardMap.controlFlow(method === 'PATCH' ? cases : service, serviceSteps);
  step.detail = call.node.labelBasis === 'technical-name' ? call.node.label : spec.callee;
  operations.push({ node: operation, detail: method, children: steps, flow });
}
const board = {
  columns: [
    [{ node: client, children: clients.map((c) => c.item) }],
    [{ node: backend, children: operations }],
    [
      { node: authentication, children: [session.item, access.item] },
      { node: database, children: tables },
    ],
  ],
  links,
};

const service = {
  loop: titles.get(loopId) ?? loopName,
  guard: titles.get(decision.id) ?? guardName,
  after: titles.get(TaskBoardMap.primary(serviceView, afterName).id) ?? afterName,
  loopId,
  guardId: decision.id,
  afterId: TaskBoardMap.primary(serviceView, afterName).id,
  transferId: priorTransfer.node.id,
  saveId: write.node.id,
  collapsed: await TaskBoardMap.withPersistence(serviceView),
  expanded: await TaskBoardMap.withPersistence(body),
  decision: await TaskBoardMap.withPersistence(branches),
};
const mapDestination = new URL('../fixtures/taskboard/map.generated.ts', import.meta.url);
const mapOutput = `// Generated by scripts/generate-scoped-taskboard-journey.mts from the pinned TaskBoard SIR.
// ${scopedProjectionVersion} · ${snapshot.snapshotId}
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { ArchitectureMapData, MapInspection } from '@narys/ui/components/architecture-map';

// prettier-ignore
export const board = ${JSON.stringify(board, null, 2)} as const satisfies ArchitectureMapData;

// prettier-ignore
export const service = ${JSON.stringify(service, null, 2)} as const;

// prettier-ignore
export const inspections = ${JSON.stringify(inspections, null, 2)} as const satisfies Record<string,MapInspection>;

// prettier-ignore
export const mapResponses = ${JSON.stringify(mapReads, null, 2)} as const satisfies readonly Extract<ScopedInspectorResponse, { section: 'source' }>[];
`;

if (historical) {
  // Replay the original saved journey byte for byte, and export only the negative POST example.
  assert.equal(
    snapshot.snapshotId,
    'urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4',
  );
  assert.equal(
    CanonicalIdentity.sha256(output),
    '872636ba2b81662af9696ee664f13e0970cce067a72e17668d6f849fdc8d5916',
  );
  const post = operations.find((item) => item.detail === 'POST');
  assert(post?.children);
  for (const item of [post, session.item, access.item]) {
    assert(item.flow?.coverage.status === 'partial' && item.flow.coverage.gapIds.length === 1);
    assert.deepEqual(item.flow.inventory, []);
    assert.deepEqual(item.flow.transitions, []);
  }
  const input = post.children.find((item) => inspections[item.node.id]?.startLine === 49);
  const decision = post.children.find((item) => inspections[item.node.id]?.startLine === 50);
  const reject = decision?.branch?.steps[0];
  const create = post.children.find((item) => inspections[item.node.id]?.startLine === 58);
  assert(input && decision && reject && create);
  const scope = { ...post, children: [input, decision, create] };
  const sender = clients[1]?.item;
  assert(sender);
  const store = { node: database, children: tables };
  const ids = new Set<string>();
  function collect(item: MapItem) {
    ids.add(item.node.id);
    item.children?.forEach(collect);
    item.branch?.steps.forEach(collect);
  }
  [sender, scope, store].forEach(collect);
  const example = {
    columns: [[sender], [scope], [store]],
    links: links.filter((link) => ids.has(link.source) && ids.has(link.target)),
  };
  assert.deepEqual(example.links.map((link) => link.label).sort(), ['May create', 'POST']);
  const path = new URL('../fixtures/taskboard/missing-flow.generated.ts', import.meta.url);
  const historicalOutput = `// Generated from the archived TaskBoard snapshot by generate-scoped-taskboard-journey.mts --historical.
// ${snapshot.snapshotId}
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { ArchitectureMapData, MapInspection } from '@narys/ui/components/architecture-map';

// prettier-ignore
export const missing = ${JSON.stringify(example, null, 2)} as const satisfies ArchitectureMapData;

// prettier-ignore
export const historicalInspections = ${JSON.stringify(Object.fromEntries(Object.entries(inspections).filter(([id]) => ids.has(id))), null, 2)} as const satisfies Record<string,MapInspection>;

// prettier-ignore
export const historicalResponses = ${JSON.stringify(
    mapReads.filter((r) => ids.has(r.selection.id)),
    null,
    2,
  )} as const satisfies readonly Extract<ScopedInspectorResponse, { section: 'source' }>[];
`;
  if (process.argv.includes('--check')) assert.equal(readFileSync(path, 'utf8'), historicalOutput);
  else writeFileSync(path, historicalOutput);
  console.log('Replayed the original TaskBoard journey and verified three missing body graphs.');
} else if (process.argv.includes('--check')) {
  assert.equal(
    readFileSync(mapDestination, 'utf8'),
    mapOutput,
    'Regenerate the TaskBoard architecture map',
  );
  assert.equal(readFileSync(destination, 'utf8'), output);
  assert.equal(readFileSync(nodeDestination, 'utf8'), nodeOutput);
  assert.equal(readFileSync(connectionDestination, 'utf8'), connectionOutput);
  assert.equal(readFileSync(groupDestination, 'utf8'), groupOutput);
  assert.equal(readFileSync(sourceDestination, 'utf8'), sourceOutput);
  assert.equal(readFileSync(inspectionDestination, 'utf8'), inspectionOutput);
  assert.equal(readFileSync(explorationDestination, 'utf8'), explorationOutput);
  console.log(
    `Verified ${recordedCount} TaskBoard projections, ${journeyReads} inspections, ${Object.keys(nodes).length} nodes, ${Object.keys(connections).length} connections and ${Object.keys(groups).length} group examples against ${snapshot.snapshotId}. Checked ${Object.keys(sources).length} source results including the independent size-limit fixture and ${inspectionReads} additional reads for contextual inspection. Verified ${steps.length} exploration steps with ${guidedProjections} additional projections and ${guidedReads} additional reads. Checked ${operations.length} HTTP operations and ${mapReads.length} source bindings for the expandable map.`,
  );
} else {
  writeFileSync(destination, output);
  writeFileSync(nodeDestination, nodeOutput);
  writeFileSync(connectionDestination, connectionOutput);
  writeFileSync(groupDestination, groupOutput);
  writeFileSync(sourceDestination, sourceOutput);
  writeFileSync(inspectionDestination, inspectionOutput);
  writeFileSync(explorationDestination, explorationOutput);
  writeFileSync(mapDestination, mapOutput);
}
