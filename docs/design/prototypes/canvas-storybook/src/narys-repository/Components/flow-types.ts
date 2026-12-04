import type { Edge, Node, NodeProps, Viewport } from "@xyflow/react";
import type { ComponentType } from "react";
import type { FlowState } from "../../posthog-purge-review";

export interface FlowChildPreview {
  readonly id: string;
  readonly label: string;
  readonly condition?: string;
  readonly action?: string;
  readonly control?: string;
  readonly expanded?: boolean;
  readonly onOpen: () => void;
}
export type FlowCard = Node<{
  state: FlowState; selected: boolean; located: boolean; onSelect: () => void;
  focused: boolean;
  onFocus?: () => void;
  children?: readonly FlowChildPreview[];
  drilldown?: FlowChildPreview;
  reference?: FlowChildPreview;
  dragFromCard?: boolean;
  onMove?: (dx: number, dy: number) => void;
}, "state">;
export interface FlowRegion {
  readonly id: string;
  readonly label: string;
  readonly kind: "subflow" | "loop" | "transaction" | "runtime";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly headerAttached?: boolean;
}
export type TransactionBox = Node<{
  label: string;
  kind?: FlowRegion["kind"];
  emphasis?: "active" | "ancestor";
  headerAttached?: boolean;
}, "transaction">;
export type FlowNode = FlowCard | TransactionBox;
export type BendEdge = Edge<{ lane: number; loop: boolean; crossing?: boolean; dimmed?: boolean }, "bend">;
export type HandoffEdge = Edge<{ id: string; action: string; onFollow: (id: string) => void; relationship?: boolean; lane?: number; dimmed?: boolean }, "handoff">;
export type FlowEdge = Edge | BendEdge | HandoffEdge;
export type FlowViewportTarget = { readonly id: string; readonly preferOverview?: boolean; readonly keepZoom?: boolean; readonly neighborhood?: boolean;
  readonly anchor?: { readonly x: number; readonly y: number; readonly viewport: Viewport } }
  | { readonly viewport: Viewport }
  | { readonly fit: true }
  | { readonly overview: true };

export interface FlowGraphPresentation {
  readonly Node: ComponentType<NodeProps<FlowCard>>;
  readonly Controls: ComponentType<{ readonly onFit: () => void }>;
  readonly fitPadding?: number | `${number}px`;
}
