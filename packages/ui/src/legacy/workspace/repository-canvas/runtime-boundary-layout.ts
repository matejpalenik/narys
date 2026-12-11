import {
  layoutExpandableFlow,
  type ExpandableFlow,
  type ExpandableLayout,
  type ExpandableState,
} from './expandable-flow';
import type { FlowState, FlowTransition } from './flow-diagram';
import type { FlowRegion } from './narys-repository/Components/flow-types';

const cardX = 240; // The anchor used by the existing expandable flow layout.
const cardHeight = 56;
const columnGap = 196;
const regionPadding = 20;

class RuntimeBoundaryLayout {
  private constructor() {}

  public static arrangeColumns(
    this: void,
    columns: readonly (readonly ExpandableLayout[])[],
    stableRootAnchors = false,
  ): { x: number; left: number; right: number }[] {
    let x = 0;
    return columns.map((pieces) => {
      const left = stableRootAnchors
        ? -regionPadding
        : Math.min(...pieces.map((part) => part.diagram.bounds.x - cardX));
      const right = Math.max(
        ...pieces.map((part) => part.diagram.bounds.x + part.diagram.bounds.width - cardX),
      );
      const placement = { x: x - left, left: x, right: x + right - left };
      x = placement.right + columnGap;
      return placement;
    });
  }

  /** Aligns the visible steps by execution order across runtime lanes. */
  public static layoutRuntimeLanes(
    this: void,
    flow: ExpandableFlow,
    expanded: ReadonlySet<string>,
    title: string,
  ): ExpandableLayout {
    const tracks = flow.states.map((header) => ({
      header,
      heading: RuntimeBoundaryLayout.#piece({ ...header, body: undefined }, expanded, title),
      steps: expanded.has(header.id)
        ? (header.body?.states ?? []).map((state) => ({
            state,
            layout: RuntimeBoundaryLayout.#piece(state, expanded, title),
          }))
        : [],
    }));
    const columns = RuntimeBoundaryLayout.arrangeColumns(
      tracks.map((track) => [track.heading, ...track.steps.map((step) => step.layout)]),
    );
    const result = RuntimeBoundaryLayout.#compose(title, flow);
    const endpoints = new Map<string, { entry: string; exit: string; column: Column }>();
    for (const [index, track] of tracks.entries()) {
      const column = columns[index];
      if (!column) continue;
      result.add(track.heading, column.x, 0);
      if (track.header.body) result.controls.push(track.header);
      for (const step of track.header.body?.states ?? []) {
        endpoints.set(step.id, { entry: track.header.id, exit: track.header.id, column });
      }
    }

    let y = 100;
    let lastBottom = cardHeight;
    const steps = tracks.flatMap((track, index) =>
      track.steps.map((step) => ({ ...step, column: columns[index] })),
    );
    steps.sort((a, b) => (a.state.row ?? 0) - (b.state.row ?? 0));
    for (const { state, layout, column } of steps) {
      if (!column) continue;
      result.add(layout, column.x, y);
      endpoints.set(state.id, { entry: state.id, exit: layout.exit, column });
      lastBottom = y + RuntimeBoundaryLayout.#bottom(layout);
      y = lastBottom + 46;
    }
    for (const [index, track] of tracks.entries()) {
      if (!track.steps.length) continue;
      const column = columns[index];
      if (!column) continue;
      const { left, right } = column;
      result.regions.unshift({
        id: `expanded-${track.header.id}`,
        label: `${track.header.title} group`,
        kind: 'runtime',
        x: left,
        y: -regionPadding,
        width: right - left,
        height: lastBottom + regionPadding * 2,
      });
    }

    for (const edge of flow.transitions) {
      const source = endpoints.get(edge.from);
      const target = endpoints.get(edge.to);
      if (!source || !target || source.exit === target.entry) continue;
      const link = { ...edge, from: source.exit, to: target.entry };
      if (source.column === target.column) {
        result.transitions.push(link);
        continue;
      }
      const goesRight = source.column.x < target.column.x;
      const right = goesRight ? target.column : source.column;
      const neighbor = columns[columns.indexOf(right) - 1];
      if (!neighbor) continue;
      const lane = (neighbor.right + right.left) / 2 + (goesRight ? -30 : 30);
      result.transitions.push(
        RuntimeBoundaryLayout.#crossing(link, source.column, target.column, lane),
      );
    }
    return result.finish(columns.at(-1)?.right ?? 0, lastBottom + regionPadding, 360);
  }

  /** Keeps connections on component cards and expands each column independently. */
  public static layoutSystemMap(
    this: void,
    flow: ExpandableFlow,
    expanded: ReadonlySet<string>,
    title: string,
    stableGroupWidths = false,
    options?: { readonly stableRootAnchors?: boolean },
  ): ExpandableLayout {
    const groups = new Map<number, ExpandableState[]>();
    for (const [index, state] of flow.states.entries()) {
      const column = state.column ?? index;
      groups.set(column, [...(groups.get(column) ?? []), state]);
    }
    const parts = [...groups.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, states]) =>
        states.map((state) => {
          const layout = RuntimeBoundaryLayout.#piece(state, expanded, title);
          return {
            state,
            layout:
              stableGroupWidths && layout.regions.length
                ? RuntimeBoundaryLayout.#reserveNestedWidths(state, layout, title)
                : layout,
          };
        }),
      );
    const columns = RuntimeBoundaryLayout.arrangeColumns(
      parts.map((column) => column.map((part) => part.layout)),
      options?.stableRootAnchors,
    );
    const locations = new Map<string, Column>();
    const result = RuntimeBoundaryLayout.#compose(title, flow);
    let height = cardHeight;
    for (const [index, column] of parts.entries()) {
      let y = 0;
      for (const { state, layout } of column) {
        const placement = columns[index];
        if (!placement) continue;
        result.add(layout, placement.x, y);
        locations.set(state.id, placement);
        height = Math.max(height, y + RuntimeBoundaryLayout.#bottom(layout));
        y += RuntimeBoundaryLayout.#bottom(layout) + 96;
      }
    }
    for (const edge of flow.transitions) {
      const source = locations.get(edge.from);
      const target = locations.get(edge.to);
      if (source && target)
        result.transitions.push(RuntimeBoundaryLayout.#crossing(edge, source, target));
    }
    return result.finish(columns.at(-1)?.right ?? 0, height, 260);
  }

  static #piece(
    state: ExpandableState,
    expanded: ReadonlySet<string>,
    title: string,
  ): ExpandableLayout {
    return layoutExpandableFlow(
      { states: [{ ...state, column: undefined }], transitions: [], exit: state.id },
      expanded,
      title,
      36,
    );
  }

  static #reserveNestedWidths(
    state: ExpandableState,
    layout: ExpandableLayout,
    title: string,
  ): ExpandableLayout {
    const expanded = new Set<string>();
    function collectGroups(node: ExpandableState) {
      if (!node.body) return;
      expanded.add(node.id);
      for (const child of node.body.states) collectGroups(child);
    }
    collectGroups(state);
    if (expanded.size === layout.regions.length) return layout;

    const full = RuntimeBoundaryLayout.#piece(state, expanded, title);
    const widths = new Map(full.regions.map(({ id, x, width }) => [id, { x, width }]));
    const { x, width } = full.diagram.bounds;
    return {
      ...layout,
      diagram: { ...layout.diagram, bounds: { ...layout.diagram.bounds, x, width } },
      regions: layout.regions.map((region) => ({ ...region, ...widths.get(region.id) })),
    };
  }

  static #bottom(layout: ExpandableLayout): number {
    return Math.max(
      ...layout.diagram.states.map((state) => state.y + cardHeight),
      ...layout.regions.map((region) => region.y + region.height),
    );
  }

  static #compose(title: string, flow: ExpandableFlow) {
    const states: FlowState[] = [];
    const transitions: FlowTransition[] = [];
    const regions: FlowRegion[] = [];
    const controls: ExpandableState[] = [];
    return {
      regions,
      controls,
      transitions,
      add(layout: ExpandableLayout, x: number, y: number) {
        const dx = x - cardX;
        states.push(
          ...layout.diagram.states.map((state) => ({ ...state, x: state.x + dx, y: state.y + y })),
        );
        regions.push(
          ...layout.regions.map((region) => ({ ...region, x: region.x + dx, y: region.y + y })),
        );
        transitions.push(
          ...layout.diagram.transitions.map((edge) => ({
            ...edge,
            lane: edge.lane === undefined ? undefined : edge.lane + dx,
          })),
        );
        controls.push(...layout.controls);
      },
      finish(width: number, height: number, minHeight = 0): ExpandableLayout {
        return {
          diagram: {
            title,
            summary: '',
            states,
            transitions,
            bounds: {
              x: -16,
              y: -34,
              width: width + 32,
              height: Math.max(minHeight, height + 52),
            },
          },
          regions,
          controls,
          exit: flow.exit,
        };
      },
    };
  }

  static #crossing(
    edge: FlowTransition,
    source: Column,
    target: Column,
    lane?: number,
  ): FlowTransition {
    const [left, right] = source.x < target.x ? [source, target] : [target, source];
    return {
      ...edge,
      across: source.x < target.x ? 'right' : 'left',
      lane: lane ?? (left.right + right.left) / 2,
    };
  }
}

export const layoutRuntimeLanes = RuntimeBoundaryLayout.layoutRuntimeLanes;
export const layoutSystemMap = RuntimeBoundaryLayout.layoutSystemMap;

type Column = ReturnType<typeof RuntimeBoundaryLayout.arrangeColumns>[number];
