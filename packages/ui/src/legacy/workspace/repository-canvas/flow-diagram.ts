import type { SourceExcerpt } from '../evidence-panel';

export type FlowState = {
  readonly title: string;
  readonly detail: string;
  readonly sources: readonly SourceExcerpt[];
} & {
  readonly id: string;
  readonly kind:
    | 'entry'
    | 'action'
    | 'call'
    | 'decision'
    | 'database'
    | 'wait'
    | 'return'
    | 'throw'
    | 'continue'
    | 'subflow'
    | 'loop'
    | 'migration'
    | 'schema'
    | 'table';
  readonly kindLabel?: string | undefined;
  readonly x: number;
  readonly y: number;
  readonly opens?: 'workflow' | 'activity' | 'teams' | 'purge' | undefined;
};

class FlowCardGeometry {
  public static readonly width: number = 300;

  private constructor() {}

  public static compactControlPointWidth(
    this: void,
    state: Pick<FlowState, 'title' | 'kindLabel'>,
  ): number {
    return Math.max(130, 56 + Math.max(state.title.length, state.kindLabel?.length ?? 0) * 8);
  }
}

export const flowCardWidth = FlowCardGeometry.width;
export const compactControlPointWidth = FlowCardGeometry.compactControlPointWidth;

export interface FlowTransition {
  readonly from: string;
  readonly to: string;
  readonly label?: string | undefined;
  readonly route?: 'side' | 'skip' | 'loop' | 'merge' | undefined;
  readonly straight?: boolean | undefined;
  readonly forward?: boolean | undefined;
  readonly sideBranch?: boolean | undefined;
  readonly visibleDeparture?: string | undefined;
  readonly quietLabel?: boolean | undefined;
  readonly headerEndpoint?: 'source' | 'target' | undefined;
  readonly lane?: number | undefined;
  readonly laneScope?: string | undefined;
  readonly across?: 'right' | 'left' | undefined;
  readonly relationship?: boolean | undefined;
  readonly handoff?:
    | {
        readonly id: string;
        readonly action: string;
        readonly inspectEvidence?: boolean | undefined;
      }
    | undefined;
}

export interface PostHogFlowDiagram {
  readonly title: string;
  readonly summary: string;
  readonly states: readonly FlowState[];
  readonly transitions: readonly FlowTransition[];
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly transaction?:
    | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
    | undefined;
}
