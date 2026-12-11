import type { Edge, Node } from '@narys/projection/model';
import type { ProjectionGraphScene } from './contracts';
import { contributesToForwardLayout } from './presentation';

interface Link {
  readonly edge: Edge;
  readonly source: string;
  readonly target: string;
}

interface Box {
  readonly node: Node;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cardWidth: number;
  readonly cardHeight: number;
}

const columnGap = 60;
const rowGap = 72;
const regionInset = 28;
const regionHeader = 100;

class ProjectionLayout {
  private constructor() {}

  static #layerMembers(members: readonly string[], links: readonly Link[]): string[][] {
    const outgoing = new Map(members.map((id) => [id, new Set<string>()]));
    const incoming = new Map(members.map((id) => [id, new Set<string>()]));
    for (const link of links) {
      if (link.source === link.target) continue;
      outgoing.get(link.source)?.add(link.target);
      incoming.get(link.target)?.add(link.source);
    }

    const remaining = new Set(members);
    const ranks = new Map<string, number>();
    const layers: string[][] = [];
    while (remaining.size) {
      const ready = [...remaining].filter((id) => incoming.get(id)?.size === 0);
      // Geometry can cut a cycle to assign ranks without removing its rendered edge.
      const candidates = ready.length
        ? ready
        : [...remaining]
            .sort(
              (a, b) =>
                (incoming.get(a)?.size ?? 0) - (incoming.get(b)?.size ?? 0) || a.localeCompare(b),
            )
            .slice(0, 1);
      for (const id of candidates) {
        const rank = ranks.get(id) ?? 0;
        const layer = layers[rank] ?? [];
        layer.push(id);
        layers[rank] = layer;
        remaining.delete(id);
        for (const target of outgoing.get(id) ?? []) {
          if (!remaining.has(target)) continue;
          incoming.get(target)?.delete(id);
          ranks.set(target, Math.max(ranks.get(target) ?? 0, rank + 1));
        }
      }
    }

    const order = new Map<string, number>();
    function center(id: string) {
      const neighbors = links
        .filter((link) => link.target === id)
        .flatMap(({ source }) => {
          const position = order.get(source);
          return position === undefined ? [] : [position];
        });
      return neighbors.length ? neighbors.reduce((a, b) => a + b, 0) / neighbors.length : 0;
    }
    for (const layer of layers) {
      layer.sort((a, b) => center(a) - center(b) || a.localeCompare(b));
      for (const [index, id] of layer.entries()) order.set(id, index - (layer.length - 1) / 2);
    }
    return layers;
  }

  public static layoutGraph(
    this: void,
    scene: ProjectionGraphScene,
    links: readonly Link[],
  ): readonly Box[] {
    const byId = new Map(scene.nodes.map((node) => [node.id, node]));
    const parents = new Map<string, string>();
    const groups = new Map<string | undefined, string[]>();
    for (const node of scene.nodes) {
      const parentId = node.identity === 'primary' ? node.parentNodeId : undefined;
      if (parentId) {
        const parent = byId.get(parentId);
        if (parent?.identity !== 'primary' || parent.mode !== 'expanded') {
          throw new Error(`Invalid visual parent for ${node.id}`);
        }
        parents.set(node.id, parentId);
      }
      const group = groups.get(parentId) ?? [];
      group.push(node.id);
      groups.set(parentId, group);
    }

    for (const id of parents.keys()) {
      const seen = new Set<string>([id]);
      for (let parent = parents.get(id); parent; parent = parents.get(parent)) {
        if (seen.has(parent)) throw new Error(`Cyclic visual placement: ${id}`);
        seen.add(parent);
      }
    }

    const architecture = scene.request.mode === 'architecture';
    const sizes = new Map<string, Omit<Box, 'node' | 'x' | 'y'> & { children: readonly Box[] }>();
    const portCounts = new Map<string, { in: number; out: number }>();
    for (const port of scene.ports) {
      const count = portCounts.get(port.nodeId) ?? { in: 0, out: 0 };
      count[port.direction] += 1;
      portCounts.set(port.nodeId, count);
    }

    function groupLayout(parentId?: string): {
      width: number;
      height: number;
      boxes: readonly Box[];
    } {
      const horizontal = architecture && !parentId;
      const crossGap = horizontal ? rowGap : columnGap;
      const rankGap = horizontal ? 124 : rowGap;
      const members = groups.get(parentId) ?? [];
      const scopeMember = new Set(members);
      function branch(id: string) {
        while (!scopeMember.has(id)) {
          const parent = parents.get(id);
          if (!parent) return undefined;
          id = parent;
        }
        return id;
      }

      const visibleLinks = links.flatMap((link) => {
        const source = branch(link.source);
        const target = branch(link.target);
        return source && target && source !== target ? [{ ...link, source, target }] : [];
      });
      const ranks =
        scene.request.mode === 'membership'
          ? members.map((id) => [id])
          : ProjectionLayout.#layerMembers(
              [...members].sort(),
              visibleLinks.filter(
                ({ edge, target }) =>
                  contributesToForwardLayout(edge) ||
                  (edge.kind === 'control-flow' &&
                    edge.qualifier.transitionKind === 'finally-resume' &&
                    !visibleLinks.some(
                      (candidate) =>
                        candidate.source === target && contributesToForwardLayout(candidate.edge),
                    )),
              ),
            );
      const layers = horizontal
        ? ranks
        : ranks.flatMap((layer) => {
            const bands: string[][] = [];
            for (let start = 0; start < layer.length; start += 4)
              bands.push(layer.slice(start, start + 4));
            return bands;
          });

      for (const id of members) {
        const node = byId.get(id);
        if (!node) throw new Error(`Missing layout placement: ${id}`);
        const children = groupLayout(id);
        const ports = portCounts.get(id);
        const span = 16 * (Math.max(ports?.in ?? 0, ports?.out ?? 0) + 1);
        const point =
          node.kind === 'ControlPoint' ||
          (node.identity === 'alias' && node.recordKind === 'ControlPoint');
        const cardWidth = point
          ? node.label.length > 24
            ? 226
            : 190
          : /\S{25}/.test(node.label)
            ? 340
            : 300;
        const headerWidth = Math.max(cardWidth, horizontal ? 0 : span);
        const headerHeight = Math.max(56, horizontal ? span : 0);
        const width = Math.max(
          headerWidth,
          children.width + (children.boxes.length ? regionInset * 2 : 0),
        );
        const height = Math.max(
          headerHeight,
          children.height + (children.boxes.length ? regionInset + regionHeader : 0),
        );
        sizes.set(id, {
          width,
          height,
          cardWidth: headerWidth,
          cardHeight: headerHeight,
          children: children.boxes,
        });
      }

      const size = (id: string) => {
        const box = sizes.get(id);
        if (!box) throw new Error(`Missing layout dimensions: ${id}`);
        return box;
      };
      const cross = (id: string) => (horizontal ? size(id).height : size(id).width);
      const rank = (id: string) => (horizontal ? size(id).width : size(id).height);
      const crossSizes = layers.map(
        (layer) =>
          layer.reduce((total, id) => total + cross(id), 0) + crossGap * (layer.length - 1),
      );
      const maxCross = Math.max(0, ...crossSizes);
      let primary = 0;
      const boxes: Box[] = [];
      for (const [index, layer] of layers.entries()) {
        let secondary = architecture ? 0 : (maxCross - (crossSizes[index] ?? 0)) / 2;
        for (const id of layer) {
          const node = byId.get(id);
          if (!node) throw new Error(`Missing layout placement: ${id}`);
          const { width, height, cardWidth, cardHeight, children } = size(id);
          boxes.push(
            {
              node,
              width,
              height,
              cardWidth,
              cardHeight,
              x: (parentId ? regionInset : 0) + (horizontal ? primary : secondary),
              y: (parentId ? regionHeader : 0) + (horizontal ? secondary : primary),
            },
            ...children,
          );
          secondary += cross(id) + crossGap;
        }
        primary += Math.max(...layer.map(rank)) + rankGap;
      }
      const maxRank = Math.max(0, primary - rankGap);
      return {
        boxes,
        width: horizontal ? maxRank : maxCross,
        height: horizontal ? maxCross : maxRank,
      };
    }

    return groupLayout().boxes;
  }

  public static routeOuterEdges(
    this: void,
    boxes: readonly Box[],
    links: readonly Link[],
    horizontal: boolean,
  ): {
    tracks: Map<string, { rail: number; index: number }>;
    bounds: { x: number; y: number; width: number; height: number };
  } {
    const absolute = new Map<string, Box>();
    for (const box of boxes) {
      const parentId = box.node.identity === 'primary' ? box.node.parentNodeId : undefined;
      const parent = parentId ? absolute.get(parentId) : undefined;
      absolute.set(box.node.id, {
        ...box,
        x: box.x + (parent?.x ?? 0),
        y: box.y + (parent?.y ?? 0),
      });
    }

    const tracks = new Map<string, { rail: number; index: number }>();
    const active = { left: [] as number[], right: [] as number[] };
    const candidates = links
      .flatMap(({ edge, source, target }) => {
        const from = absolute.get(source);
        const to = absolute.get(target);
        if (!from || !to) return [];
        const a = horizontal ? from.x + from.width : from.y + from.height;
        const b = horizontal ? to.x : to.y;
        const kind = edge.kind === 'control-flow' ? edge.qualifier.transitionKind : undefined;
        const exception = kind === 'exception' || kind === 'throw';
        const isLoop = kind === 'continue' || kind === 'iteration-next';
        const crossesLayer = b - a > rowGap * 2 + 46;
        if (b >= a && !crossesLayer && !exception) return [];
        return [
          {
            edge,
            start: Math.min(a, b) - 48,
            end: Math.max(a, b) + 48,
            from,
            to,
            side: horizontal || isLoop ? ('left' as const) : ('right' as const),
          },
        ];
      })
      .sort((a, b) => a.start - b.start || a.edge.id.localeCompare(b.edge.id));

    for (const { edge, start, end, side, from, to } of candidates) {
      const rows = active[side];
      const available = rows.findIndex((previous) => previous < start);
      const index = available < 0 ? rows.length : available;
      rows[index] = end;
      const siblings = [...absolute.values()].filter((box) => {
        if (
          box.node.identity === 'primary' &&
          box.node.mode === 'expanded' &&
          box !== from &&
          box !== to
        )
          return false;
        const position = horizontal ? box.x : box.y;
        return position < end && position + (horizontal ? box.width : box.height) > start;
      });
      const offset = 30 + index * 15;
      const rail =
        side === 'left'
          ? Math.min(...siblings.map((box) => (horizontal ? box.y : box.x))) - offset
          : Math.max(...siblings.map((box) => box.x + box.width)) + offset;
      tracks.set(edge.id, { rail, index });
    }
    const rails = [...tracks.values()].map(({ rail }) => rail);
    const allBoxes = [...absolute.values()];
    const left = Math.min(
      0,
      ...allBoxes.map(({ x }) => x),
      ...(horizontal ? [] : rails.map((rail) => rail - 96)),
    );
    const top = Math.min(
      0,
      ...allBoxes.map(({ y }) => y),
      ...(horizontal ? rails.map((rail) => rail - 18) : [-44]),
    );
    const right = Math.max(
      0,
      ...allBoxes.map(({ x, width }) => x + width),
      ...(horizontal ? [] : rails.map((rail) => rail + 96)),
    );
    const bottom =
      Math.max(0, ...allBoxes.map(({ y, height }) => y + height)) + (horizontal ? 0 : 44);
    return { tracks, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
  }
}

export const layoutGraph = ProjectionLayout.layoutGraph;
export const routeOuterEdges = ProjectionLayout.routeOuterEdges;
