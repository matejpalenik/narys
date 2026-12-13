import { ProjectionWire } from '@narys/projection/wire';
import type {
  Edge,
  Node,
  Port,
  ProjectionRequest as UnscopedRequest,
  ProjectionScene as UnscopedScene,
} from '@narys/projection/model';
import {
  scopedProjectionVersion,
  type ScopedExactScene,
  type ScopedProjectionRequest,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';

export type ProjectionRequest = UnscopedRequest | ScopedProjectionRequest;
export type ProjectionScene = UnscopedScene | ScopedExactScene;
export type Selection = Readonly<{ kind: 'node' | 'edge' | 'port' | 'member'; id: string }>;

/** Carries a recoverable read interruption from a pinned projection request. */
export class ScopeReadInterruption extends Error {
  public constructor(
    readonly state: 'limited' | 'context-refused',
    readonly destination: SceneDestination,
    readonly result?: Extract<ScopedProjectionResult, { kind: 'limited' }>,
  ) {
    super(state === 'limited' ? 'Read limit reached' : 'Requested context unavailable');
    this.name = 'ScopeReadInterruption';
  }
}

export interface SceneDestination<Request extends ProjectionRequest = ProjectionRequest> {
  readonly label: string;
  readonly sceneId?: string;
  readonly request: Request;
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
  readonly inspectRecordId?: string;
  /** Requires an explicit choice in the inspector before this action can open. */
  readonly requiresChoice?: true;
  readonly treatment?: 'reproject' | 'inline';
}

export interface ProjectionProvider {
  load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene>;
  actions(scene: ProjectionScene): readonly SceneAction[];
}

class ProjectionContract {
  static #validation: ProjectionWire | undefined;
  static #scopedValidation: ScopedProjectionWire | undefined;

  private constructor() {}

  static #normalizeJson(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(ProjectionContract.#normalizeJson);
    if (value === null || typeof value !== 'object') return value;
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(
      entries.map(([key, child]) => [key, ProjectionContract.#normalizeJson(child)]),
    );
  }

  public static sameBinding(this: void, left: unknown, right: unknown): boolean {
    return (
      JSON.stringify(ProjectionContract.#normalizeJson(left)) ===
      JSON.stringify(ProjectionContract.#normalizeJson(right))
    );
  }

  public static scopedWire(this: void): ScopedProjectionWire {
    return (ProjectionContract.#scopedValidation ??= new ScopedProjectionWire());
  }

  public static isScopedVersion(this: void, value: unknown): boolean {
    return (
      value !== null &&
      typeof value === 'object' &&
      'schemaVersion' in value &&
      value.schemaVersion === scopedProjectionVersion
    );
  }

  public static readScene(
    this: void,
    value: unknown,
    location?: SceneDestination,
  ): ProjectionScene {
    if (ProjectionContract.isScopedVersion(value))
      return ProjectionContract.#requireDestination(
        ProjectionContract.scopedWire().scene(value),
        location,
      );
    return ProjectionContract.readUnscopedScene(value, location);
  }

  public static readUnscopedScene(
    this: void,
    value: unknown,
    location?: SceneDestination,
  ): UnscopedScene {
    const scene = (ProjectionContract.#validation ??= new ProjectionWire()).scene(value);
    return ProjectionContract.#requireDestination(scene, location);
  }

  public static requestMatches(
    this: void,
    request: ProjectionRequest,
    target: ProjectionRequest,
  ): boolean {
    if (request.schemaVersion === scopedProjectionVersion) {
      const { continuation, ...scope } = request;
      return (
        (continuation === undefined || target.schemaVersion === scopedProjectionVersion) &&
        ProjectionContract.sameBinding(scope, target)
      );
    }
    return ProjectionContract.sameBinding(request, target);
  }

  static #requireDestination<Scene extends ProjectionScene>(
    scene: Scene,
    location?: SceneDestination,
  ): Scene {
    if (
      location &&
      ((location.sceneId !== undefined && location.sceneId !== scene.sceneId) ||
        !ProjectionContract.requestMatches(location.request, scene.request))
    ) {
      throw new Error('Projection does not match the requested scene and snapshot.');
    }
    return scene;
  }
}

class SceneElements {
  private constructor() {}

  public static selectionExists(this: void, scene: ProjectionScene, selection: Selection): boolean {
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

  public static canonicalId(this: void, node: Node): string {
    return node.identity === 'primary' ? node.primaryId : node.canonicalId;
  }

  public static edgeEndpoints(
    this: void,
    edge: Edge,
    ports: ReadonlyMap<string, Port>,
  ):
    | { source: string; target: string; sourceHandle?: never; targetHandle?: never }
    | { source: string; target: string; sourceHandle: string; targetHandle: string } {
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
}

export const sameBinding = ProjectionContract.sameBinding;
export const scopedWire = ProjectionContract.scopedWire;
export const readScene = ProjectionContract.readScene;
export const readUnscopedScene = ProjectionContract.readUnscopedScene;
export const requestMatches = ProjectionContract.requestMatches;
export const selectionExists = SceneElements.selectionExists;
export const canonicalId = SceneElements.canonicalId;
export const edgeEndpoints = SceneElements.edgeEndpoints;
