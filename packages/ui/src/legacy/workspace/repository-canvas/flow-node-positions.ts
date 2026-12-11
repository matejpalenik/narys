import { expandedRegionPadding } from './expandable-flow';
import type { FlowRegion } from './narys-repository/Components/flow-types';
import type { FlowTransition } from './flow-diagram';

export interface FlowPoint {
  readonly x: number;
  readonly y: number;
}
interface FlowRect extends FlowPoint {
  readonly width: number;
  readonly height: number;
}
export interface FlowCardPosition extends FlowRect {
  readonly id: string;
}

const origin = { x: 0, y: 0 };

class WorkflowCardLayout {
  private constructor() {}

  /** Apply drag offsets after layout so manual moves participate in reflow. */
  public static placeWorkflowCards(
    this: void,
    cards: ReadonlyMap<string, FlowCardPosition>,
    regions: readonly FlowRegion[],
    bounds: FlowRect,
    parents: ReadonlyMap<string, string>,
    offsets: ReadonlyMap<string, FlowPoint>,
    attachGroupHeaders = false,
  ): {
    cards: ReadonlyMap<string, FlowCardPosition>;
    regions: readonly FlowRegion[];
    bounds: FlowRect;
  } {
    if (!offsets.size && !attachGroupHeaders) return { cards, regions, bounds };
    const placed = new Map<string, FlowCardPosition>();
    function place(base: FlowCardPosition): FlowCardPosition {
      const prior = placed.get(base.id);
      if (prior) return prior;
      const parent = cards.get(parents.get(base.id) ?? '');
      const nextParent = parent ? place(parent) : origin;
      const offset = offsets.get(base.id) ?? origin;
      const card = {
        ...base,
        x: base.x + nextParent.x - (parent?.x ?? 0) + offset.x,
        y: base.y + nextParent.y - (parent?.y ?? 0) + offset.y,
      };
      placed.set(base.id, card);
      return card;
    }

    for (const base of cards.values()) place(base);
    const frames = new Map<string, FlowRegion>(
      regions.map((region) => {
        const owner = region.id.slice('expanded-'.length);
        const before = cards.get(owner);
        const after = placed.get(owner);
        const x = before && after ? after.x - before.x : 0;
        const y = before && after ? after.y - before.y : 0;
        const frame = { ...region, x: region.x + x, y: region.y + y };
        if (!attachGroupHeaders || !after || !region.id.startsWith('expanded-'))
          return [region.id, frame];
        const bottom = Math.max(frame.y + frame.height, after.y + after.height);
        return [
          region.id,
          { ...frame, y: after.y, height: bottom - after.y, headerAttached: true },
        ];
      }),
    );

    for (const card of placed.values()) {
      const base = cards.get(card.id);
      if (!base) continue;
      let depth = 1;
      for (let parent = parents.get(card.id); parent; parent = parents.get(parent), depth++) {
        const region = frames.get(`expanded-${parent}`);
        const owner = placed.get(parent);
        const originalOwner = cards.get(parent);
        if (!region || !owner || !originalOwner) continue;
        const dx = card.x - base.x - (owner.x - originalOwner.x);
        const dy = card.y - base.y - (owner.y - originalOwner.y);
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          frames.set(region.id, {
            ...region,
            ...WorkflowCardLayout.#include(
              region,
              card,
              depth,
              region.headerAttached ? owner.height : 0,
            ),
          });
        }
      }
    }
    for (const frame of frames.values()) {
      if (!frame.headerAttached) continue;
      const owner = placed.get(frame.id.slice('expanded-'.length));
      if (!owner) continue;
      placed.set(owner.id, { ...owner, x: frame.x, y: frame.y, width: frame.width });
    }
    const contents = [...placed.values(), ...frames.values()];
    const fitted = contents.reduce<FlowRect>(
      (content, item) => WorkflowCardLayout.#include(content, item),
      contents[0] ?? bounds,
    );
    return { cards: placed, regions: [...frames.values()], bounds: offsets.size ? fitted : bounds };
  }

  public static routeMovedEdge(
    this: void,
    edge: FlowTransition,
    base: ReadonlyMap<string, FlowCardPosition>,
    placed: ReadonlyMap<string, FlowCardPosition>,
  ): FlowTransition {
    const from = placed.get(edge.from);
    const to = placed.get(edge.to);
    if (!from || !to) return edge;
    if (edge.sideBranch) {
      if (from.x + from.width < to.x)
        return { ...edge, across: 'right', lane: (from.x + from.width + to.x) / 2 };
      if (to.x + to.width < from.x)
        return { ...edge, across: 'left', lane: (to.x + to.width + from.x) / 2 };
      return { ...edge, route: 'skip', lane: Math.max(from.x + from.width, to.x + to.width) + 28 };
    }
    if (base === placed) return edge;
    if (edge.laneScope && edge.lane !== undefined) {
      const owner = placed.get(edge.laneScope);
      const original = base.get(edge.laneScope);
      const ownerShift =
        owner && original ? owner.x - original.x + expandedRegionPadding.inline : 0;
      if (edge.across) {
        const [left, right] = edge.across === 'right' ? [from, to] : [to, from];
        const start = left.x + left.width;
        if (start < right.x) {
          return { ...edge, lane: Math.min(right.x, Math.max(start, edge.lane + ownerShift)) };
        }
        return {
          ...edge,
          across: undefined,
          route: 'skip',
          lane: Math.max(from.x + from.width, to.x + to.width) + 28,
        };
      }
      if (edge.route === 'loop') {
        return {
          ...edge,
          lane: Math.min(
            edge.lane + ownerShift,
            edge.headerEndpoint === 'source' ? Infinity : from.x - 12,
            edge.headerEndpoint === 'target' ? Infinity : to.x - 12,
          ),
        };
      }
      return {
        ...edge,
        lane: Math.max(
          edge.lane + ownerShift,
          edge.headerEndpoint === 'source' ? from.x : from.x + from.width + 12,
          edge.headerEndpoint === 'target' ? to.x : to.x + to.width + 12,
        ),
      };
    }
    const fromShift = from.x - (base.get(edge.from)?.x ?? from.x);
    const toShift = to.x - (base.get(edge.to)?.x ?? to.x);
    if (Math.abs(fromShift - toShift) < 0.01)
      return edge.lane === undefined || fromShift === 0
        ? edge
        : { ...edge, lane: edge.lane + fromShift };

    const fromRight = from.x + from.width;
    const toRight = to.x + to.width;
    if (edge.across || edge.route === 'side') {
      if (fromRight <= to.x) return { ...edge, across: 'right', lane: (fromRight + to.x) / 2 };
      if (toRight <= from.x) return { ...edge, across: 'left', lane: (toRight + from.x) / 2 };
      return { ...edge, across: undefined, route: 'skip', lane: Math.max(fromRight, toRight) + 28 };
    }
    if (edge.route === 'loop') return { ...edge, lane: Math.min(from.x, to.x) - 28 };
    if (edge.route === 'skip') return { ...edge, lane: Math.max(fromRight, toRight) + 28 };
    if (edge.route === 'merge') return { ...edge, lane: from.x + from.width / 2 };
    return edge;
  }

  static #include(bounds: FlowRect, rect: FlowRect, regionDepth = 0, headerHeight = 0): FlowRect {
    const inlinePadding = regionDepth * expandedRegionPadding.inline;
    const x = Math.min(bounds.x, rect.x - inlinePadding);
    const y = Math.min(bounds.y, rect.y - regionDepth * (expandedRegionPadding.top + headerHeight));
    return {
      x,
      y,
      width: Math.max(bounds.x + bounds.width, rect.x + rect.width + inlinePadding) - x,
      height:
        Math.max(
          bounds.y + bounds.height,
          rect.y + rect.height + regionDepth * expandedRegionPadding.bottom,
        ) - y,
    };
  }
}

export const placeWorkflowCards = WorkflowCardLayout.placeWorkflowCards;
export const routeMovedEdge = WorkflowCardLayout.routeMovedEdge;
