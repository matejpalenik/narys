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

export interface FlowTransition {
  readonly from: string;
  readonly to: string;
  readonly label?: string | undefined;
  readonly route?: 'side' | 'skip' | 'loop' | 'merge' | undefined;
  readonly lane?: number | undefined;
  readonly across?: 'right' | 'left' | undefined;
  readonly relationship?: boolean | undefined;
  readonly handoff?:
    | {
        readonly id: string;
        readonly action: string;
        readonly inspectEvidence?: boolean | undefined;
      }
    | undefined;
  readonly relationshipIds?: readonly string[] | undefined;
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
