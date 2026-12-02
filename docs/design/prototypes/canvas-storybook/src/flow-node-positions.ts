import type { FlowRegion } from "./PostHogPurgeReview";
import type { FlowTransition } from "./posthog-purge-review";

export interface FlowPoint { readonly x: number; readonly y: number }
interface FlowRect extends FlowPoint { readonly width: number; readonly height: number }
export interface FlowCardPosition extends FlowRect { readonly id: string }

const origin = { x: 0, y: 0 };

function include(bounds: FlowRect, rect: FlowRect, padding = 0): FlowRect {
  const x = Math.min(bounds.x, rect.x - padding);
  const y = Math.min(bounds.y, rect.y - padding);
  return { x, y, width: Math.max(bounds.x + bounds.width, rect.x + rect.width + padding) - x,
    height: Math.max(bounds.y + bounds.height, rect.y + rect.height + padding) - y };
}

/** Apply drag offsets after layout so manual moves participate in reflow. */
export function placeWorkflowCards(cards: ReadonlyMap<string, FlowCardPosition>, regions: readonly FlowRegion[], bounds: FlowRect,
  parents: ReadonlyMap<string, string>, offsets: ReadonlyMap<string, FlowPoint>) {
  if (!offsets.size) return { cards, regions, bounds };
  const placed = new Map<string, FlowCardPosition>();
  function place(base: FlowCardPosition): FlowCardPosition {
    const prior = placed.get(base.id);
    if (prior) return prior;
    const parent = cards.get(parents.get(base.id) ?? "");
    const nextParent = parent ? place(parent) : origin;
    const offset = offsets.get(base.id) ?? origin;
    const card = { ...base, x: base.x + nextParent.x - (parent?.x ?? 0) + offset.x,
      y: base.y + nextParent.y - (parent?.y ?? 0) + offset.y };
    placed.set(base.id, card);
    return card;
  }

  for (const base of cards.values()) place(base);
  const frames = new Map(regions.map(region => {
    const owner = region.id.slice("expanded-".length);
    const before = cards.get(owner);
    const after = placed.get(owner);
    const x = before && after ? after.x - before.x : 0;
    const y = before && after ? after.y - before.y : 0;
    return [region.id, { ...region, x: region.x + x, y: region.y + y }];
  }));

  for (const card of placed.values()) {
    const base = cards.get(card.id)!;
    let padding = 18;
    for (let parent = parents.get(card.id); parent; parent = parents.get(parent), padding += 18) {
      const region = frames.get(`expanded-${parent}`);
      const owner = placed.get(parent);
      const originalOwner = cards.get(parent);
      if (!region || !owner || !originalOwner) continue;
      const dx = (card.x - base.x) - (owner.x - originalOwner.x);
      const dy = (card.y - base.y) - (owner.y - originalOwner.y);
      if (Math.abs(dx) > .01 || Math.abs(dy) > .01) frames.set(region.id, { ...region, ...include(region, card, padding) });
    }
  }
  const contents = [...placed.values(), ...frames.values()];
  const fitted = contents.reduce<FlowRect>((content, item) => include(content, item), contents[0] ?? bounds);
  return { cards: placed, regions: [...frames.values()], bounds: fitted };
}

export function routeMovedEdge(edge: FlowTransition, base: ReadonlyMap<string, FlowCardPosition>, placed: ReadonlyMap<string, FlowCardPosition>): FlowTransition {
  if (base === placed) return edge;
  const from = placed.get(edge.from);
  const to = placed.get(edge.to);
  if (!from || !to) return edge;
  const fromShift = from.x - (base.get(edge.from)?.x ?? from.x);
  const toShift = to.x - (base.get(edge.to)?.x ?? to.x);
  if (Math.abs(fromShift - toShift) < .01) return edge.lane === undefined || fromShift === 0 ? edge : { ...edge, lane: edge.lane + fromShift };

  const fromRight = from.x + from.width;
  const toRight = to.x + to.width;
  if (edge.across || edge.route === "side") {
    if (fromRight <= to.x) return { ...edge, across: "right", lane: (fromRight + to.x) / 2 };
    if (toRight <= from.x) return { ...edge, across: "left", lane: (toRight + from.x) / 2 };
    return { ...edge, across: undefined, route: "skip", lane: Math.max(fromRight, toRight) + 28 };
  }
  if (edge.route === "loop") return { ...edge, lane: Math.min(from.x, to.x) - 28 };
  if (edge.route === "skip") return { ...edge, lane: Math.max(fromRight, toRight) + 28 };
  if (edge.route === "merge") return { ...edge, lane: from.x + from.width / 2 };
  return edge;
}
