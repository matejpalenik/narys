import type { ArchitectureEdge } from '@narys/ui/components/architecture-edge';
import type { layoutArchitectureMap } from '@narys/ui/lib/architecture-map-layout';
import { cn } from '@narys/ui/lib/utils';
import { BranchAlternatives, type BranchFork } from './branch-alternatives';
import type { InlineChoice } from '../../fixtures/projection/inline-branches';

type Graph = ReturnType<typeof layoutArchitectureMap>;
type Link = InlineChoice['paths'][number][number];
type Outcome = { choice: InlineChoice; indices: number[]; fork?: BranchFork };
export type ChooseEdge = (edge: ArchitectureEdge, outcome?: Outcome, trigger?: HTMLElement) => void;

// Match placements and transition evidence before exposing any label. Several
// distinct branches can have the same text or lead to the same visible node.
export function inlineControls(graph: Graph, choices: ReadonlyMap<string, InlineChoice>) {
  const edges = new Map(
    graph.edges
      .filter((edge) => edge.data?.control)
      .map((edge) => [edge.source + '--' + edge.target, edge]),
  );
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const edge of graph.edges) {
    if (!edge.ariaLabel) continue;
    if (names.has(edge.ariaLabel)) repeated.add(edge.ariaLabel);
    names.add(edge.ariaLabel);
  }
  function resolve(link: Link) {
    const source = graph.owners.get(link.source)?.item.node.id;
    const target = graph.owners.get(link.target)?.item.node.id;
    if (!source || !target) return;
    if (source === target) return null; // Both steps are inside the same summary.
    const edge = edges.get(source + '--' + target);
    if (edge?.data?.witnesses?.some((w) => link.witnesses.includes(w))) return edge;
  }
  const outcomes = new Map<string, Outcome>();
  for (const [id, choice] of choices) {
    const placement = graph.visible.get(id);
    // A folded switch's exit can aggregate several hidden cases.
    if (!placement || (choice.item.children?.length && !placement.expanded)) continue;
    choice.paths.forEach(([first], index) => {
      if (!first || first.source !== id) return;
      const edge = resolve(first);
      if (!edge || edge.source !== id) return;
      const outcome = outcomes.get(edge.id) ?? { choice, indices: [] };
      outcome.indices.push(index);
      outcomes.set(edge.id, outcome);
    });
  }
  for (const edge of edges.values()) {
    const group = outcomes.get(edge.id);
    if (!group || group.indices.length < 2) continue;
    group.fork = BranchAlternatives.forEdge(group.choice, edge.target, group.indices);
  }
  return { resolve, outcomes, repeated, visible: graph.visible };
}

type Controls = ReturnType<typeof inlineControls>;

/** Match existing placements and control evidence. Never draw an edge from source order. */
export function originMarks(
  controls: Controls,
  choice: InlineChoice | undefined,
  reference: InlineChoice['branch']['references'][number] | undefined,
) {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  const reveal = new Set<string>();
  if (!choice || !reference) return { nodes, edges, reveal };
  for (const step of [...reference.steps, ...reference.writes]) {
    const member = choice.members.get(step.recordId);
    if (member) nodes.add(member.item.node.id);
  }
  for (const write of reference.writes) {
    let source = choice.members.get(write.recordId);
    if (!source) continue;
    if (!controls.visible.has(source.item.node.id)) {
      for (const id of source.parents) reveal.add(id);
      const folded = source.parents.findLast((id) => controls.visible.has(id));
      if (folded) nodes.add(folded);
    }
    const witnesses: string[] = [];
    for (const step of write.toUse) {
      witnesses.push(step.id);
      const target = choice.members.get(step.targetId) ?? choice.members.get(step.recordId);
      if (!target || target === source) continue;
      const edge = controls.resolve({
        source: source.item.node.id,
        target: target.item.node.id,
        kind: step.transitionKind,
        witnesses,
      });
      if (edge === undefined) break;
      if (edge) edges.add(edge.id);
      witnesses.length = 0;
      source = target;
    }
  }
  return { nodes, edges, reveal };
}

export function inlineMarks(
  controls: Controls,
  choice: InlineChoice | undefined,
  indices?: readonly number[],
  connection?: ArchitectureEdge,
) {
  const kept = new Set<string>();
  const highlighted = new Set<string>();
  const selected = new Set<string>();
  const shared = new Set<string>();
  const breaks = new Map<string, Outcome>();
  function keep(key: string) {
    let owner = controls.visible.get(key);
    if (!owner) return;
    if (!owner.expanded || owner.item.node.kind !== 'Loop') highlighted.add(key);
    while (owner) {
      kept.add(owner.item.node.id);
      owner = owner.parent;
    }
  }
  function mark(edge: ArchitectureEdge, into: Set<string>) {
    into.add(edge.id);
    keep(edge.source);
    keep(edge.target);
  }
  if (connection) mark(connection, selected);
  const routes = choice?.paths.map((row, i) => {
    const edges: ArchitectureEdge[] = [];
    for (const link of row) {
      const edge = controls.resolve(link);
      if (edge === null) continue;
      if (!edge) break;
      if (link.kind === 'break') {
        const exit = breaks.get(edge.id) ?? { choice, indices: [] };
        exit.indices.push(i);
        breaks.set(edge.id, exit);
      }
      edges.push(edge);
    }
    return edges;
  });
  if (routes && indices?.length) {
    // When several evaluations share a label, only their common prefix is established.
    for (const [step, edge] of (routes[indices[0]] ?? []).entries()) {
      if (!indices.every((i) => routes[i]?.[step] === edge)) break;
      mark(edge, indices.length === 1 ? selected : shared);
    }
  }
  return {
    ...controls,
    kept,
    highlighted,
    selected,
    shared,
    breaks,
    choice,
    active: selected.size > 0 || shared.size > 0,
  };
}

export function inlineEdge(
  edge: ArchitectureEdge,
  route: ReturnType<typeof inlineMarks>,
  choose: ChooseEdge,
  origin = false,
  selectPath?: (id: string) => void,
  active?: string,
): ArchitectureEdge {
  if (!edge.data) return edge;
  const hit = origin || route.selected.has(edge.id);
  const shared = route.shared.has(edge.id);
  const outcome = route.outcomes.get(edge.id);
  const focused = outcome && outcome.choice === route.choice;
  const exit = route.breaks.get(edge.id);
  const first = outcome?.indices.map((i) => outcome.choice.paths[i][0]) ?? [];
  const distinct = new Set(first.map((link) => link.caseExpression ?? link.kind));
  let label = edge.data.label;
  if (distinct.size > 1)
    label = distinct.size + (first.every((link) => link.kind === 'case') ? ' cases' : ' outcomes');
  else if (first[0]?.kind === 'case-unmatched') label = 'No match';
  else if (exit) label = 'Break';
  const source = route.visible.get(edge.source)?.item;
  const target = route.visible.get(edge.target)?.item;
  const ariaLabel =
    label !== edge.data.label && source && target
      ? label +
        ' from ' +
        (source.label ?? source.node.label) +
        ' to ' +
        (target.label ?? target.node.label)
      : edge.ariaLabel;
  const quiet = !focused && !hit && !shared;
  const hideUntilSelected = !outcome && !exit && !shared && edge.data.hideUntilSelected;
  const action = (!hideUntilSelected || hit) && edge.data.witnesses?.length;
  const parent =
    edge.ariaLabel && route.repeated.has(edge.ariaLabel)
      ? route.visible.get(edge.source)?.parent?.item
      : undefined;
  const count = outcome?.fork?.paths.length;
  const context = parent ? ' in ' + (parent.label ?? parent.node.label) : '';
  return {
    ...edge,
    selected: hit,
    ariaLabel,
    className: cn(edge.className, route.active && !hit && !shared && 'opacity-25'),
    data: {
      ...edge.data,
      label,
      hideUntilSelected,
      shared,
      ...(edge.data.fork && { fork: { ...edge.data.fork, active, onSelect: selectPath } }),
      ...(action && {
        outcome: {
          name: 'Highlight ' + (focused ? label : (ariaLabel ?? label) + context),
          quiet,
          count,
          grouped: distinct.size > 1,
          choose: (trigger) => choose(edge, outcome ?? exit, trigger),
        },
      }),
    },
  };
}

export function inlineViewport(
  inline: InlineChoice,
  graph: Graph,
  width: number,
  height: number,
  narrow: boolean,
) {
  // Fit the choice and the continuation together. Choosing another path in
  // this same layout must leave a manually panned or zoomed viewport alone.

  const bounds = [
    inline.item.node.id,
    ...inline.paths.flatMap((row) => row.map((link) => link.target)),
  ].flatMap((key) => graph.visible.get(key) ?? []);
  const root = graph.visible.get(inline.item.node.id);
  if (root && bounds.length) {
    const loop = root.parent?.item.node.kind === 'Loop' ? root.parent : undefined;
    const focus =
      loop && !narrow && loop.height * 0.72 <= height - 62
        ? [loop]
        : bounds.filter((p) => p !== loop);
    const left = Math.min(...focus.map((p) => p.x));
    const right = Math.max(...focus.map((p) => p.x + p.width));
    const top = Math.min(...focus.map((p) => p.y));
    const bottom = Math.max(...focus.map((p) => p.y + (p === loop ? p.height : 72)));
    const zoom = Math.max(
      narrow ? 0.48 : 0.72,
      Math.min((width - 48) / (right - left), (height - 86) / (bottom - top), narrow ? 0.78 : 0.96),
    );
    const x = Math.max(16 - left * zoom, (width - (left + right) * zoom) / 2);
    const y = Math.max(12 - top * zoom, (height - 44 - (top + bottom) * zoom) / 2);
    return { x, y, zoom };
  }
}
