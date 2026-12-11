import type {
  Edge,
  GraphScene,
  Node,
  Port,
  ProjectionScene,
} from '../../contract/generated/model.ts';
import type { InspectorRequest, InspectorResponse } from '../../inspector/src/model.ts';

// Reference-only adapter. No React Flow, layout, SIR access or semantic derivation.
export type RendererNode = Readonly<{
  id: string;
  renderer: Node['kind'];
  variant: Node['variant'];
  parentId?: string;
  data: Node;
  handles: readonly Port[];
}>;
export type RendererEdge = Readonly<{
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  data: Edge;
}>;
export type RendererGraph = Readonly<{
  nodes: readonly RendererNode[];
  edges: readonly RendererEdge[];
}>;
export class RenderAdapter {
  public static graph(scene: GraphScene): RendererGraph {
    const nodes = new Map<string, Node>();
    const ports = new Map<string, Port>();
    const handles = new Map<string, Port[]>();
    const edges = new Set<string>();
    const usedPorts = new Set<string>();
    for (const n of scene.nodes) {
      if (nodes.has(n.id)) throw new Error('Duplicate placement');
      nodes.set(n.id, n);
      handles.set(n.id, []);
    }
    for (const n of scene.nodes) {
      if (n.identity !== 'primary') continue;
      let parent = n.parentNodeId;
      const visited = new Set([n.id]);
      while (parent !== undefined) {
        if (visited.has(parent)) throw new Error('Cyclic placement');
        visited.add(parent);
        const p = nodes.get(parent);
        if (p?.identity !== 'primary' || p.mode !== 'expanded')
          throw new Error('Invalid visual parent');
        parent = p.parentNodeId;
      }
    }
    for (const p of scene.ports) {
      if (ports.has(p.id)) throw new Error('Duplicate port');
      const target = handles.get(p.nodeId);
      if (!target) throw new Error('Port owner missing');
      ports.set(p.id, p);
      target.push(p);
    }
    const mapped = scene.edges.map((edge): RendererEdge => {
      if (edges.has(edge.id)) throw new Error('Duplicate edge');
      edges.add(edge.id);
      if (edge.kind === 'relation') {
        if (!nodes.has(edge.sourceNodeId) || !nodes.has(edge.targetNodeId))
          throw new Error('Missing relationship endpoint');
        return { id: edge.id, source: edge.sourceNodeId, target: edge.targetNodeId, data: edge };
      }
      const s = ports.get(edge.sourcePortId),
        t = ports.get(edge.targetPortId);
      if (
        !s ||
        !t ||
        s.direction !== 'out' ||
        t.direction !== 'in' ||
        s.transitionId !== edge.transitionId ||
        t.transitionId !== edge.transitionId
      )
        throw new Error('Invalid flow ports');
      if (usedPorts.has(s.id) || usedPorts.has(t.id)) throw new Error('Reused exact flow port');
      usedPorts.add(s.id);
      usedPorts.add(t.id);
      return {
        id: edge.id,
        source: s.nodeId,
        target: t.nodeId,
        sourceHandle: s.id,
        targetHandle: t.id,
        data: edge,
      };
    });
    if (usedPorts.size !== ports.size) throw new Error('Unattached flow port');
    return {
      nodes: scene.nodes.map((n) => ({
        id: n.id,
        renderer: n.kind,
        variant: n.variant,
        ...(n.identity === 'primary' && n.parentNodeId !== undefined
          ? { parentId: n.parentNodeId }
          : {}),
        data: n,
        handles: [...(handles.get(n.id) ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
      })),
      edges: mapped,
    };
  }
  public static selectionExists(
    scene: ProjectionScene,
    selection: InspectorRequest['selection'],
  ): boolean {
    if (scene.kind === 'member-list')
      return (
        selection.kind === 'member' && scene.page.entries.some((n) => n.recordId === selection.id)
      );
    switch (selection.kind) {
      case 'node':
        return scene.nodes.some((n) => n.id === selection.id);
      case 'edge':
        return scene.edges.some((e) => e.id === selection.id);
      case 'port':
        return scene.ports.some((p) => p.id === selection.id);
      case 'member':
        return false;
    }
  }
}

export type Frame = Readonly<{
  scene: ProjectionScene;
  viewport: Readonly<{ x: number; y: number; zoom: number }>;
  selection: InspectorRequest['selection'] | null;
  section: InspectorRequest['section'];
  localOffsets: Readonly<Record<string, Readonly<{ x: number; y: number }>>>;
}>;
export class ReturnHistory {
  readonly #frames: Frame[] = [];
  public push(frame: Frame): void {
    this.#frames.push(structuredClone(frame));
  }
  // In production, the caller must reauthorize and revalidate the saved frame before committing it.
  public peek(): Frame | undefined {
    const frame = this.#frames.at(-1);
    return frame ? structuredClone(frame) : undefined;
  }
  public pop(): Frame | undefined {
    const frame = this.#frames.pop();
    return frame ? structuredClone(frame) : undefined;
  }
}
export class RequestFence {
  #epoch: number = 0;
  public begin(): number {
    return ++this.#epoch;
  }
  public invalidate(): void {
    this.#epoch++;
  }
  public acceptsProjection(
    ticket: number,
    current: ProjectionScene,
    received: ProjectionScene,
  ): boolean {
    // Caller ALSO verifies expected request/policy/route and authorization before committing.
    return (
      ticket === this.#epoch &&
      current.request.scope.snapshotId === received.request.scope.snapshotId
    );
  }
  public acceptsInspector(
    ticket: number,
    current: ProjectionScene,
    request: InspectorRequest,
    response: InspectorResponse,
  ): boolean {
    // Caller also validates full request params and response schema; request epoch changes on selection/section changes.
    return (
      ticket === this.#epoch &&
      current.sceneId === request.sceneId &&
      current.request.scope.snapshotId === request.snapshotId &&
      response.sceneId === request.sceneId &&
      response.snapshotId === request.snapshotId &&
      response.section === request.section &&
      response.selection.kind === request.selection.kind &&
      response.selection.id === request.selection.id &&
      RenderAdapter.selectionExists(current, request.selection)
    );
  }
}
