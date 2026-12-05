import type { Edge, Node, NodeProps, Viewport } from '@xyflow/react';
import type { ComponentType } from 'react';
import type { FlowState, FlowTransition } from '../../flow-diagram';

export interface FlowChildPreview {
  readonly id: string;
  readonly label: string;
  readonly condition?: string | undefined;
  readonly action?: string | undefined;
  readonly control?: string | undefined;
  readonly expanded?: boolean | undefined;
  readonly onOpen: () => void;
}
export type FlowCard = Node<
  {
    state: FlowState;
    selected: boolean;
    located: boolean;
    onSelect: () => void;
    focused: boolean;
    onFocus?: (() => void) | undefined;
    children?: readonly FlowChildPreview[] | undefined;
    drilldown?: FlowChildPreview | undefined;
    reference?: FlowChildPreview | undefined;
    dragFromCard?: boolean | undefined;
    onMove?: ((dx: number, dy: number) => void) | undefined;
  },
  'state'
>;
export interface FlowRegion {
  readonly id: string;
  readonly label: string;
  readonly kind: 'subflow' | 'loop' | 'transaction' | 'runtime';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly headerAttached?: boolean | undefined;
}
export type TransactionBox = Node<
  {
    label: string;
    kind?: FlowRegion['kind'] | undefined;
    emphasis?: 'active' | 'ancestor' | undefined;
    headerAttached?: boolean | undefined;
  },
  'transaction'
>;
export type FlowNode = FlowCard | TransactionBox;
export type BendEdge = Edge<
  {
    lane: number;
    loop: boolean;
    crossing?: boolean | undefined;
    straight?: boolean | undefined;
    forward?: boolean | undefined;
    quietLabel?: boolean | undefined;
    sourcePoint?: { x: number; y: number } | undefined;
    targetPoint?: { x: number; y: number } | undefined;
    headerEndpoint?: FlowTransition['headerEndpoint'];
    dimmed?: boolean | undefined;
    inspection?:
      | {
          readonly id: string;
          readonly action: string;
          readonly onInspect: (id: string) => void;
        }
      | undefined;
  },
  'bend'
>;
export type HandoffEdge = Edge<
  {
    id: string;
    action: string;
    onFollow: (id: string) => void;
    relationship?: boolean | undefined;
    lane?: number | undefined;
    dimmed?: boolean | undefined;
  },
  'handoff'
>;
export type FlowEdge = Edge | BendEdge | HandoffEdge;
export type FlowViewportTarget =
  | {
      readonly id: string;
      readonly preferOverview?: boolean | undefined;
      readonly keepZoom?: boolean | undefined;
      readonly neighborhood?: boolean | undefined;
      readonly anchor?:
        { readonly x: number; readonly y: number; readonly viewport: Viewport } | undefined;
    }
  | { readonly viewport: Viewport }
  | { readonly fit: true }
  | { readonly overview: true };

export interface FlowGraphPresentation {
  readonly Node: ComponentType<NodeProps<FlowCard>>;
  readonly Controls: ComponentType<{ readonly onFit: () => void }>;
  readonly fitPadding?: number | `${number}px` | undefined;
}
