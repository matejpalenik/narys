import Ajv2020 from 'ajv/dist/2020';
import requestSchema from '@narys/projection/projection-request.schema.json';
import sceneSchema from '@narys/projection/projection-scene.schema.json';
import type {
  Edge,
  Node,
  Port,
  ProjectionRequest as LegacyRequest,
  ProjectionScene as LegacyScene,
} from '@narys/projection/model';
import {
  scopedProjectionVersion,
  type ScopedExactScene,
  type ScopedProjectionRequest,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';

export type ProjectionRequest = LegacyRequest | ScopedProjectionRequest;
export type ProjectionScene = LegacyScene | ScopedExactScene;
export type ProjectionGraphScene = Extract<ProjectionScene, { kind: 'graph' }>;
export type Selection = Readonly<{ kind: 'node' | 'edge' | 'port' | 'member'; id: string }>;

/** Carries a recoverable read interruption while the previously authorized canvas remains open. */
export class ScopeReadInterruption extends Error {
  constructor(
    readonly state: 'limited' | 'context-refused',
    readonly destination: SceneDestination,
    readonly result?: Extract<ScopedProjectionResult, { kind: 'limited' }>,
  ) {
    super(state === 'limited' ? 'Read limit reached' : 'Requested context unavailable');
    this.name = 'ScopeReadInterruption';
  }
}

export type ComparisonSide = 'baseline' | 'target';
export interface SceneComparison {
  readonly id: string;
  readonly side: ComparisonSide;
}

export interface SceneDestination<Request extends ProjectionRequest = ProjectionRequest> {
  readonly label: string;
  readonly sceneId?: string;
  readonly request: Request;
  readonly comparison?: SceneComparison;
}

export interface SceneLocation<
  Request extends ProjectionRequest = ProjectionRequest,
> extends SceneDestination<Request> {
  readonly sceneId: string;
}

export interface SceneAction<Request extends ProjectionRequest = ProjectionRequest> {
  readonly label: string;
  readonly destination: SceneDestination<Request>;
  readonly selection?: Selection;
  readonly targetSelection?: Selection;
  readonly recordSelectionHistory?: true;
  readonly inspectRecordId?: string;
  /** Requires an explicit choice in the inspector before this action can open. */
  readonly requiresChoice?: true;
  readonly treatment?: 'reproject' | 'inline';
  readonly disclosureExpanded?: boolean;
  readonly targetOnly?: boolean;
}

export interface ProjectionProvider {
  load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene>;
  actions(scene: ProjectionScene): readonly SceneAction[];
  continuation?(scene: ProjectionScene): SceneDestination | undefined;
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
let scopedValidation: ScopedProjectionWire | undefined;

export function scopedWire(): ScopedProjectionWire {
  return (scopedValidation ??= new ScopedProjectionWire());
}

export function isScopedVersion(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    'schemaVersion' in value &&
    value.schemaVersion === scopedProjectionVersion
  );
}

function compileSchemas() {
  const ajv = new Ajv2020({ strict: true });
  return {
    request: ajv.compile<LegacyRequest>(requestSchema),
    scene: ajv.compile<LegacyScene>(sceneSchema),
  };
}

export function readRequest(value: unknown): ProjectionRequest {
  if (isScopedVersion(value)) return scopedWire().request(value);
  return readLegacyRequest(value);
}

export function readLegacyRequest(value: unknown): LegacyRequest {
  validation ??= compileSchemas();
  if (!validation.request(value)) throw new Error('Invalid projection request.');
  return value;
}

export function readScene(value: unknown, location?: SceneDestination): ProjectionScene {
  if (isScopedVersion(value)) return requireDestination(scopedWire().scene(value), location);
  return readLegacyScene(value, location);
}

export function readLegacyScene(value: unknown, location?: SceneDestination): LegacyScene {
  validation ??= compileSchemas();
  if (!validation.scene(value)) {
    const error = validation.scene.errors?.[0];
    throw new Error(
      `Invalid projection at ${error?.instancePath || '/'}: ${error?.message ?? 'unknown schema violation'}`,
    );
  }
  readLegacyRequest(value.request);
  return requireDestination(value, location);
}

export function requestMatches(request: ProjectionRequest, target: ProjectionRequest): boolean {
  if (request.schemaVersion === scopedProjectionVersion) {
    const { continuation, ...scope } = request;
    return (
      (continuation === undefined || target.schemaVersion === scopedProjectionVersion) &&
      sameBinding(scope, target)
    );
  }
  return sameBinding(request, target);
}

function requireDestination<Scene extends ProjectionScene>(
  scene: Scene,
  location?: SceneDestination,
): Scene {
  if (
    location &&
    ((location.sceneId !== undefined && location.sceneId !== scene.sceneId) ||
      !requestMatches(location.request, scene.request))
  ) {
    throw new Error('Projection does not match the requested scene and snapshot.');
  }
  return scene;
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
