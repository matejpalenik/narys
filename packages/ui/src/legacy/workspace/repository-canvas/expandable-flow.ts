import type { FlowRegion } from './narys-repository/Components/flow-types';
import {
  compactControlPointWidth,
  flowCardWidth as cardWidth,
  type FlowState,
  type FlowTransition,
  type PostHogFlowDiagram,
} from './flow-diagram';

export interface ExpandableState extends Omit<FlowState, 'x' | 'y'> {
  readonly row?: number | undefined;
  readonly column?: number | undefined;
  readonly body?: ExpandableFlow | undefined;
  readonly region?: Pick<FlowRegion, 'kind' | 'label'> | undefined;
}

export interface ExpandableFlow {
  readonly states: readonly ExpandableState[];
  readonly transitions: readonly FlowTransition[];
  readonly exit: string;
  readonly entryEdge?: boolean | undefined;
}

interface FlowLayout {
  readonly states: FlowState[];
  readonly transitions: FlowTransition[];
  readonly regions: FlowRegion[];
  readonly controls: ExpandableState[];
  readonly exit: string;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

const cardHeight = 56;
const columnGap = 382;
const padding = 18;
export const expandedRegionPadding = { top: 32, inline: 24, bottom: 24 } as const;

class ExpandableFlowLayout {
  private constructor() {}

  public static layoutExpandableFlow(
    this: void,
    flow: ExpandableFlow,
    expanded: ReadonlySet<string>,
    title: string,
    rowGap = 48,
  ): ExpandableLayout {
    const result = ExpandableFlowLayout.#layoutFlow(flow, expanded, 240, 0, rowGap);
    return {
      diagram: {
        title,
        summary: '',
        states: result.states,
        transitions: result.transitions,
        bounds: {
          x: result.left - padding,
          y: -padding * 2,
          width: result.right - result.left + padding * 2,
          height: Math.max(420, result.bottom + padding * 3),
        },
      },
      regions: result.regions,
      controls: result.controls,
      exit: result.exit,
    };
  }

  static #layoutFlow(
    flow: ExpandableFlow,
    expanded: ReadonlySet<string>,
    x: number,
    top: number,
    rowGap: number,
  ): FlowLayout {
    const states: FlowState[] = [];
    const transitions: FlowTransition[] = [];
    const regions: FlowRegion[] = [];
    const controls: ExpandableState[] = [];
    const exits = new Map<string, string>();
    const rows = new Map<number, ExpandableState[]>();
    for (const [index, state] of flow.states.entries()) {
      const row = state.row ?? index;
      const siblings = rows.get(row) ?? [];
      siblings.push(state);
      rows.set(row, siblings);
    }

    let y = top;
    let left = x;
    let right = x;
    let bottom = top;
    for (const row of [...rows.keys()].sort((a, b) => a - b)) {
      for (const state of rows.get(row) ?? []) {
        const nodeX = x + (state.column ?? 0) * columnGap;
        const { body, region, ...card } = state;
        states.push({ ...card, x: nodeX, y });
        const overhang =
          state.kind === 'entry'
            ? Math.max(0, (compactControlPointWidth(state) - cardWidth) / 2)
            : 0;
        left = Math.min(left, nodeX - overhang);
        right = Math.max(right, nodeX + cardWidth + overhang);
        bottom = Math.max(bottom, y + cardHeight);
        if (body) {
          controls.push(state);
          if (expanded.has(state.id)) {
            const innerGap = Math.max(rowGap - 8, expandedRegionPadding.top + 4);
            const inner = ExpandableFlowLayout.#layoutFlow(
              body,
              expanded,
              nodeX,
              y + cardHeight + innerGap,
              rowGap,
            );
            const first = inner.states[0];
            const groupX = Math.min(nodeX, inner.left) - expandedRegionPadding.inline;
            const groupY = y - expandedRegionPadding.top;
            const groupRight =
              Math.max(nodeX + cardWidth, inner.right) + expandedRegionPadding.inline;
            const groupBottom = inner.bottom + expandedRegionPadding.bottom;
            regions.push(
              {
                id: `expanded-${state.id}`,
                label: region?.label ?? (state.kind === 'loop' ? 'Loop body' : 'Expanded flow'),
                kind: region?.kind ?? (state.kind === 'loop' ? 'loop' : 'subflow'),
                x: groupX,
                y: groupY,
                width: groupRight - groupX,
                height: groupBottom - groupY,
              },
              ...inner.regions,
            );
            states.push(...inner.states);
            transitions.push(...inner.transitions);
            controls.push(...inner.controls);
            if (first && body.entryEdge !== false)
              transitions.push({ from: state.id, to: first.id });
            exits.set(state.id, inner.exit);
            left = Math.min(left, groupX);
            right = Math.max(right, groupRight);
            bottom = Math.max(bottom, groupBottom);
          }
        }
      }
      y = bottom + rowGap;
    }
    for (const transition of flow.transitions) {
      const lane =
        transition.route === 'loop'
          ? left - 112
          : transition.route === 'skip'
            ? right + (transition.label ? 72 : 26)
            : transition.route === 'merge'
              ? x + columnGap + cardWidth / 2
              : undefined;
      if (transition.route === 'loop' && lane !== undefined) left = Math.min(left, lane - 55);
      if (transition.route === 'skip' && lane !== undefined)
        right = Math.max(right, lane + (transition.label ? 100 : 0));
      transitions.push({
        ...transition,
        lane,
        from: exits.get(transition.from) ?? transition.from,
      });
    }
    return {
      states,
      transitions,
      regions,
      controls,
      exit: exits.get(flow.exit) ?? flow.exit,
      left,
      right,
      bottom,
    };
  }
}

export const layoutExpandableFlow = ExpandableFlowLayout.layoutExpandableFlow;

export interface ExpandableLayout {
  readonly diagram: PostHogFlowDiagram;
  readonly regions: readonly FlowRegion[];
  readonly controls: readonly ExpandableState[];
  readonly exit: string;
}
