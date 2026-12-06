import Ajv2020 from 'ajv/dist/2020';
import requestSchema from '@narys/projection/projection-request.schema.json';
import sceneSchema from '@narys/projection/projection-scene.schema.json';
import type {
  Edge,
  Node,
  Port,
  ProjectionRequest,
  ProjectionScene,
} from '@narys/projection/model';

export type { ProjectionRequest, ProjectionScene };
export type Selection = Readonly<{ kind: 'node' | 'edge' | 'port' | 'member'; id: string }>;

export interface SceneDestination {
  readonly label: string;
  readonly sceneId?: string;
  readonly request: ProjectionRequest;
}

export interface SceneLocation extends SceneDestination {
  readonly sceneId: string;
}

export interface SceneAction {
  readonly label: string;
  readonly destination: SceneDestination;
  readonly selection?: Selection;
  readonly targetSelection?: Selection;
  readonly treatment?: 'reproject' | 'inline';
  readonly disclosureExpanded?: boolean;
  readonly targetOnly?: boolean;
}

export interface ProjectionProvider {
  load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene>;
  actions(scene: ProjectionScene): readonly SceneAction[];
}

export function selectionExists(scene: ProjectionScene, selection: Selection): boolean {
  if (scene.kind === 'member-list') {
    return (
      selection.kind === 'member' &&
      scene.page.entries.some((entry) => entry.recordId === selection.id)
    );
  }
  switch (selection.kind) {
    case 'node':
      return scene.nodes.some((node) => node.id === selection.id);
    case 'edge':
      return scene.edges.some((edge) => edge.id === selection.id);
    case 'port':
      return scene.ports.some((port) => port.id === selection.id);
    case 'member':
      return false;
  }
}

function normalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries.map(([key, child]) => [key, normalizeJson(child)]));
}

export function sameBinding(left: unknown, right: unknown): boolean {
  return JSON.stringify(normalizeJson(left)) === JSON.stringify(normalizeJson(right));
}

let validation: ReturnType<typeof compileSchemas> | undefined;

function compileSchemas() {
  const ajv = new Ajv2020({ strict: true });
  return {
    request: ajv.compile<ProjectionRequest>(requestSchema),
    scene: ajv.compile<ProjectionScene>(sceneSchema),
  };
}

export function readRequest(value: unknown): ProjectionRequest {
  validation ??= compileSchemas();
  if (!validation.request(value)) throw new Error('Invalid projection request.');
  return value;
}

export function readScene(value: unknown, location?: SceneDestination): ProjectionScene {
  validation ??= compileSchemas();
  if (!validation.scene(value)) {
    const error = validation.scene.errors?.[0];
    throw new Error(
      `Invalid projection at ${error?.instancePath || '/'}: ${error?.message ?? 'unknown schema violation'}`,
    );
  }
  readRequest(value.request);
  if (
    location &&
    ((location.sceneId !== undefined && location.sceneId !== value.sceneId) ||
      !sameBinding(location.request, value.request))
  ) {
    throw new Error('Projection does not match the requested scene and snapshot.');
  }
  return value;
}

export function canonicalId(node: Node): string {
  return node.identity === 'primary' ? node.primaryId : node.canonicalId;
}

export function edgeEndpoints(edge: Edge, ports: ReadonlyMap<string, Port>) {
  if (edge.kind === 'relation') return { source: edge.sourceNodeId, target: edge.targetNodeId };
  const source = ports.get(edge.sourcePortId);
  const target = ports.get(edge.targetPortId);
  if (
    !source ||
    !target ||
    source.direction !== 'out' ||
    target.direction !== 'in' ||
    source.transitionId !== edge.transitionId ||
    target.transitionId !== edge.transitionId
  ) {
    throw new Error(`Invalid flow ports for ${edge.id}`);
  }
  return {
    source: source.nodeId,
    target: target.nodeId,
    sourceHandle: source.id,
    targetHandle: target.id,
  };
}
