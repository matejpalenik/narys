import type { Edge as FlowEdge, Node as FlowNode } from '@xyflow/react';
import type { Edge, Node, Port } from '@narys/projection/model';
import { edgeEndpoints, type ProjectionGraphScene } from './contracts';
import { layoutGraph, routeOuterEdges } from './layout';
import { edgePresentation, nodePresentation } from './presentation';

export type CanvasNode = FlowNode<
  {
    projection: Node;
    ports: readonly Port[];
    presentation: ReturnType<typeof nodePresentation>;
    horizontal: boolean;
    cardWidth: number;
    cardHeight: number;
  },
  'projection'
>;

export type CanvasEdge = FlowEdge<
  {
    projection: Edge;
    presentation: ReturnType<typeof edgePresentation>;
    lane: number;
    parallel: number;
    track?: { rail: number; index: number };
    denseException: boolean;
    horizontal: boolean;
    sourceLabel: string;
    targetLabel: string;
  },
  'projection'
>;

class ReactFlowProjection {
  private constructor() {}

  static #indexById<T extends { id: string }>(values: readonly T[], name: string): Map<string, T> {
    const index = new Map(values.map((value) => [value.id, value]));
    if (index.size !== values.length) throw new Error(`Duplicate ${name} identifier.`);
    return index;
  }

  public static toReactFlow(
    this: void,
    scene: ProjectionGraphScene,
  ): {
    nodes: CanvasNode[];
    edges: CanvasEdge[];
    bounds: { x: number; y: number; width: number; height: number };
  } {
    const nodes = ReactFlowProjection.#indexById(scene.nodes, 'placement');
    const ports = ReactFlowProjection.#indexById(scene.ports, 'port');
    ReactFlowProjection.#indexById(scene.edges, 'relationship');
    const portsByOwner = new Map<string, Port[]>();
    for (const port of ports.values()) {
      if (!nodes.has(port.nodeId)) throw new Error(`Unknown port owner: ${port.nodeId}`);
      const owned = portsByOwner.get(port.nodeId) ?? [];
      owned.push(port);
      portsByOwner.set(port.nodeId, owned);
    }

    const usedPorts = new Set<string>();
    const corridors = new Map<string, string[]>();
    const endpoints = scene.edges.map((edge) => {
      const ends = edgeEndpoints(edge, ports);
      const source = nodes.get(ends.source);
      const target = nodes.get(ends.target);
      if (!source || !target) throw new Error(`Unknown relationship endpoint: ${edge.id}`);
      for (const handle of [ends.sourceHandle, ends.targetHandle]) {
        if (!handle) continue;
        if (usedPorts.has(handle)) throw new Error(`Reused exact flow port: ${handle}`);
        usedPorts.add(handle);
      }
      const corridor = [source.id, target.id].sort().join('\n');
      const lanes = corridors.get(corridor) ?? [];
      lanes.push(edge.id);
      corridors.set(corridor, lanes);
      return { edge, ends, source, target, lanes };
    });
    if (usedPorts.size !== ports.size) throw new Error('A semantic port has no exact flow edge.');
    corridors.forEach((lanes) => lanes.sort());

    const links = endpoints.map(({ edge, ends }) => ({ ...ends, edge }));
    const geometry = layoutGraph(scene, links);
    const horizontal = scene.request.mode === 'architecture';
    const relationships = horizontal
      ? routeOuterEdges(
          geometry,
          links.filter(({ edge }) => edge.kind === 'relation'),
          true,
        )
      : null;
    const flows = routeOuterEdges(
      geometry,
      horizontal ? links.filter(({ edge }) => edge.kind === 'control-flow') : links,
      false,
    );
    const bounds = relationships
      ? {
          x: Math.min(relationships.bounds.x, flows.bounds.x),
          y: Math.min(relationships.bounds.y, flows.bounds.y),
          width:
            Math.max(
              relationships.bounds.x + relationships.bounds.width,
              flows.bounds.x + flows.bounds.width,
            ) - Math.min(relationships.bounds.x, flows.bounds.x),
          height:
            Math.max(
              relationships.bounds.y + relationships.bounds.height,
              flows.bounds.y + flows.bounds.height,
            ) - Math.min(relationships.bounds.y, flows.bounds.y),
        }
      : flows.bounds;
    const exceptionCount = scene.edges.filter(
      (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'exception',
    ).length;
    const flowNodes: CanvasNode[] = geometry.map(
      ({ node, x, y, width, height, cardWidth, cardHeight }) => ({
        id: node.id,
        type: 'projection',
        position: { x, y },
        width,
        height,
        dragHandle: '.posthog-flow-drag-handle',
        ...(node.identity === 'primary' && node.parentNodeId
          ? { parentId: node.parentNodeId }
          : {}),
        ariaLabel: `${node.label}, ${nodePresentation(node).label}`,
        data: {
          projection: node,
          ports: (portsByOwner.get(node.id) ?? []).sort((a, b) => a.id.localeCompare(b.id)),
          presentation: nodePresentation(node),
          horizontal: horizontal && !(node.identity === 'primary' && node.parentNodeId),
          cardWidth,
          cardHeight,
        },
      }),
    );
    const flowEdges: CanvasEdge[] = endpoints.map(({ edge, ends, source, target, lanes }) => {
      const presentation = edgePresentation(edge);
      const relation = horizontal && edge.kind === 'relation';
      const track = (relation ? relationships?.tracks : flows.tracks)?.get(edge.id);
      return {
        id: edge.id,
        type: 'projection',
        ...ends,
        ariaLabel: `${presentation.name}: ${source.label} → ${target.label}`,
        interactionWidth: 12,
        data: {
          projection: edge,
          presentation,
          horizontal: relation,
          ...(track ? { track } : {}),
          denseException:
            exceptionCount > 3 &&
            edge.kind === 'control-flow' &&
            edge.qualifier.transitionKind === 'exception',
          lane: lanes.indexOf(edge.id) - (lanes.length - 1) / 2,
          parallel: lanes.length,
          sourceLabel: source.label,
          targetLabel: target.label,
        },
      };
    });

    return { nodes: flowNodes, edges: flowEdges, bounds };
  }
}

export const toReactFlow = ReactFlowProjection.toReactFlow;
