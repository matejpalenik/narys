import type { OverviewEntry, OverviewPage } from '@narys/projection/overview-model';
import type { RelationEdge } from '@narys/projection/model';
import { Position } from '@xyflow/react';
import { architectureConnection, type ArchitectureEdge } from '#components/architecture-edge';
import type { ArchitectureFlowNode } from '#components/architecture-flow';
import type { ConnectionHandleProps } from '#components/connection-handle';
import { edgePresentation } from '#lib/edge-presentation';

type PositionMap = Map<string, { x: number; y: number }>;
const width = 336;
const row = 136;
const column = width + 184;

// A page is bounded by the engine. Collapse strongly connected components only for ranking.
export class OverviewLayout {
  private constructor() {}

  public static positions(
    ids: readonly string[],
    edges: readonly RelationEdge[],
    columns: number,
  ): PositionMap {
    const graph = new Map(ids.toSorted().map((id) => [id, new Set<string>()]));
    const connected = new Set<string>();
    for (const { sourceNodeId: from, targetNodeId: to } of edges) {
      if (!graph.has(from) || !graph.has(to)) throw Error('Missing relationship endpoint');
      graph.get(from)?.add(to);
      connected.add(from);
      connected.add(to);
    }
    const depth = new Map<string, number>();
    const low = new Map<string, number>();
    const stack: string[] = [];
    const components = new Map<string, number>();
    const ranks: number[] = [];
    const visit = (id: string) => {
      const index = depth.size;
      depth.set(id, index);
      low.set(id, index);
      stack.push(id);
      for (const to of graph.get(id) ?? []) {
        const seen = depth.has(to);
        if (!seen) visit(to);
        if (!components.has(to))
          low.set(id, Math.min(low.get(id) ?? index, (seen ? depth : low).get(to) ?? index));
      }
      if (low.get(id) !== index) return;
      let member: string | undefined;
      do {
        member = stack.pop();
        if (member === undefined) throw Error('Missing cycle member');
        components.set(member, ranks.length);
      } while (member !== id);
      ranks.push(0);
    };
    for (const id of graph.keys()) if (connected.has(id) && !depth.has(id)) visit(id);
    const outgoing = ranks.map(() => new Set<number>());
    for (const [id, targets] of graph) {
      const source = components.get(id);
      if (source === undefined) continue;
      for (const to of targets) {
        const target = components.get(to);
        if (target !== undefined && target !== source) outgoing[source]?.add(target);
      }
    }
    for (let i = ranks.length - 1; i >= 0; i--) {
      for (const target of outgoing[i] ?? [])
        ranks[target] = Math.max(ranks[target] ?? 0, (ranks[i] ?? 0) + 1);
    }
    const bands = new Map<number, string[]>();
    const separate: string[] = [];
    for (const id of graph.keys()) {
      const component = components.get(id);
      if (component === undefined) {
        separate.push(id);
        continue;
      }
      const level = ranks[component] ?? 0;
      const band = bands.get(level) ?? [];
      band.push(id);
      bands.set(level, band);
    }
    const positions: PositionMap = new Map();
    const height = Math.max(0, ...[...bands.values()].map((band) => band.length)) * row;
    for (const [rank, band] of bands)
      band.forEach((id, i) =>
        positions.set(id, { x: rank * column, y: (height - band.length * row) / 2 + i * row }),
      );
    const count = Math.max(1, Math.min(columns, Math.ceil(Math.sqrt(separate.length))));
    separate.forEach((id, i) =>
      positions.set(id, { x: (i % count) * (width + 36), y: height + Math.floor(i / count) * row }),
    );
    return positions;
  }

  public static build(
    page: OverviewPage,
    selected: string | null,
    inspect: (id: string, trigger: HTMLElement) => void,
    columns: number,
  ) {
    const members: readonly OverviewEntry[] =
      page.anchor && page.edges.some((e) => e.sourceNodeId === page.anchor?.node.id)
        ? [page.anchor, ...page.entries]
        : page.entries;
    const entries = new Map(members.map((item) => [item.node.id, item]));
    const positions = this.positions([...entries.keys()], page.edges, columns);
    const handles = new Map<string, ConnectionHandleProps[]>();
    const connect = (node: string, type: 'source' | 'target', position: Position) => {
      const id = type + '-' + position;
      const bucket = handles.get(node) ?? [];
      if (!bucket.some((h) => h.id === id)) bucket.push({ id, type, position });
      handles.set(node, bucket);
      return id;
    };
    const bundles = new Map<string, RelationEdge[]>();
    for (const edge of page.edges) {
      const key = [edge.sourceNodeId, edge.targetNodeId, edge.family].join('/');
      const bundle = bundles.get(key) ?? [];
      bundle.push(edge);
      bundles.set(key, bundle);
    }
    const edges: ArchitectureEdge[] = [];
    for (const [id, bundle] of bundles) {
      const first = bundle[0];
      if (!first) continue;
      const source = entries.get(first.sourceNodeId)?.node;
      const target = entries.get(first.targetNodeId)?.node;
      if (!source || !target) throw Error('Missing page member');
      const from = positions.get(source.id);
      const to = positions.get(target.id);
      const same = from?.x === to?.x;
      const position = same && from && to && from.y > to.y ? Position.Left : Position.Right;
      const count = bundle.reduce((total, e) => total + e.contributions.length, 0);
      const label =
        first.family === 'module-reference'
          ? count + (count === 1 ? ' reference' : ' references')
          : edgePresentation(first).label;
      const active = selected === source.id || selected === target.id;
      const dense = bundles.size > 6;
      edges.push({
        ...architectureConnection(id, source, target, {
          ...edgePresentation(first),
          label,
          hideUntilSelected: dense && !active,
        }),
        sourceHandle: connect(source.id, 'source', position),
        targetHandle: connect(target.id, 'target', same ? position : Position.Left),
        selected: active,
        focusable: false,
        selectable: false,
      });
    }
    const nodes: ArchitectureFlowNode[] = members.map(({ node, interpreted }) => ({
      id: node.id,
      type: 'architecture',
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      width,
      selected: node.id === selected,
      draggable: false,
      focusable: false,
      selectable: false,
      data: {
        node,
        fillWidth: true,
        handles: handles.get(node.id) ?? [],
        controls: {
          ...(interpreted && { detail: 'Inferred' }),
          inspectLabel: 'Inspect ' + node.label,
          onInspect: (trigger) => inspect(node.id, trigger),
        },
      },
    }));
    return { nodes, edges };
  }
}
