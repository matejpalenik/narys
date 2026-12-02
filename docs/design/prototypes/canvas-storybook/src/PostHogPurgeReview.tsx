import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Braces, ChevronDown, ChevronRight, CircleAlert, CornerDownLeft, Database, GitBranch, GripVertical, ListTree, Maximize, Play, Repeat2, ScrollText, SquareCode, Table2, Timer, Workflow } from "lucide-react";
import {
  BaseEdge, ControlButton, Controls, EdgeLabelRenderer, getNodesBounds, getSmoothStepPath, getViewportForBounds, Handle, MarkerType, Position, ReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps, type OnNodesChange, type ReactFlowInstance, type Viewport,
} from "@xyflow/react";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { EvidenceDisclosure, EvidenceStatus } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { Button } from "./components/ui/button";
import { placeWorkflowCards, routeMovedEdge, type FlowCardPosition, type FlowPoint } from "./flow-node-positions";
import { Inspector } from "./Inspector";
import { componentSteps, flowComparison, postHogMerge, purgeComponents, type Explanation, type FlowState,
  type PostHogFlowDiagram, type PurgeComponentId } from "./posthog-purge-review";
import type { RevisionSide } from "./RevisionSwitch";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import type { WorkspaceScope } from "./workspace-model";
import "./posthog-purge-review.css";

type View = "overview" | PurgeComponentId | "algorithm";
export interface FlowChildPreview {
  readonly id: string;
  readonly label: string;
  readonly condition?: string;
  readonly action?: string;
  readonly control?: string;
  readonly expanded?: boolean;
  readonly onOpen: () => void;
}
type FlowCard = Node<{
  state: FlowState; selected: boolean; located: boolean; onSelect: () => void;
  focused: boolean;
  onFocus?: () => void;
  children?: readonly FlowChildPreview[];
  drilldown?: FlowChildPreview;
  reference?: FlowChildPreview;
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
}
type TransactionBox = Node<{ label: string; kind?: FlowRegion["kind"] }, "transaction">;
type FlowNode = FlowCard | TransactionBox;
type BendEdge = Edge<{ lane: number; loop: boolean; crossing?: boolean; dimmed?: boolean }, "bend">;
type HandoffEdge = Edge<{ id: string; action: string; onFollow: (id: string) => void; relationship?: boolean; lane?: number; dimmed?: boolean }, "handoff">;
type FlowEdge = Edge | BendEdge | HandoffEdge;
export type FlowViewportTarget = { readonly id: string; readonly preferOverview?: boolean; readonly keepZoom?: boolean; readonly neighborhood?: boolean;
  readonly anchor?: { readonly x: number; readonly y: number; readonly viewport: Viewport } }
  | { readonly viewport: Viewport }
  | { readonly fit: true }
  | { readonly overview: true };

const overview: WorkspaceScope = { id: "overview", label: "System overview", title: "System overview", kind: "overview" };
const algorithm: WorkspaceScope = { id: "algorithm", label: "Control flow", title: "Control flow", kind: "implementation" };
const components: Record<PurgeComponentId, WorkspaceScope> = {
  workflow: { id: "workflow", label: "Team deletion workflow", title: "Team deletion workflow", kind: "components" },
  purge: { id: "purge", label: "Event-property cleanup", title: "Event-property cleanup", kind: "components" },
  database: { id: "database", label: "Django database layer", title: "Django database layer", kind: "components" },
};
const symbols = { workflow: Workflow, purge: SquareCode, database: Database } as const;
const stateKinds = {
  entry: { label: "Entry", icon: Play },
  action: { label: "Action", icon: Braces },
  call: { label: "Call", icon: ArrowUpRight },
  decision: { label: "Choice", icon: GitBranch },
  database: { label: "Database", icon: Database },
  migration: { label: "Migration", icon: ScrollText },
  schema: { label: "Schema", icon: ListTree },
  table: { label: "Table", icon: Table2 },
  wait: { label: "Wait", icon: Timer },
  return: { label: "Return", icon: CornerDownLeft },
  throw: { label: "Exception", icon: CircleAlert },
  continue: { label: "Next phase", icon: ArrowRight },
  subflow: { label: "Subflow", icon: Workflow },
  loop: { label: "Loop", icon: Repeat2 },
} as const;

const ControlState = memo(function ControlState({ data }: NodeProps<FlowCard>) {
  const { state, selected, located, focused, onFocus, onSelect, children, drilldown, reference, onMove } = data;
  const { label, icon: Icon } = stateKinds[state.kind];
  const hasChildren = Boolean(children?.length);
  const headerCenter = hasChildren ? { top: 28 } : undefined;
  const toggle = drilldown?.expanded;
  const icon = <Icon size={18} className={onMove ? "size-[18px]" : undefined} aria-hidden="true" />;
  const badge = <span className="posthog-flow-icon" aria-hidden="true">{icon}</span>;
  const name = <span className="posthog-flow-step-name"><small>{state.kindLabel ?? label}</small><strong>{state.title}</strong></span>;
  const face = <>{badge}{name}</>;
  const inspectSource = <Button variant="ghost" type="button" className="posthog-flow-source nodrag nopan" aria-pressed={selected}
    data-flow-step={state.id} data-posthog-focus={`flow-${state.id}`} title="Inspect source"
    aria-label={`Inspect ${state.title}`} onClick={onSelect}>
    {onMove ? icon : <Braces size={16} aria-hidden="true" />}
  </Button>;
  const focusButton = onFocus && <Button variant="ghost" type="button" className="posthog-flow-focus nodrag nopan"
    aria-label={`Focus ${state.title} on canvas`} aria-pressed={focused} onClick={onFocus}>
    {reference && !drilldown ? <strong>{state.title}</strong> : onMove ? name : face}
  </Button>;
  const drilldownLabel = drilldown && (toggle === undefined
    ? drilldown.action ?? `Open ${drilldown.label}`
    : `${toggle ? "Collapse" : "Expand"} ${drilldown.label}`);
  return <div className="posthog-flow-state" data-kind={state.kind} data-has-children={hasChildren || undefined}
    data-located={located || undefined} data-movable={Boolean(onMove) || undefined} data-canvas-focus={Boolean(onFocus) || undefined}>
    <Handle type="target" position={Position.Top} id="top" isConnectable={false} />
    <Handle type="target" position={Position.Left} id="left-in" style={headerCenter} isConnectable={false} />
    <Handle type="target" position={Position.Right} id="right-in" style={{ top: hasChildren ? 15 : "26%" }} isConnectable={false} />
    <Handle type="source" position={Position.Bottom} id="bottom" isConnectable={false} />
    <Handle type="source" position={Position.Right} id="right" style={headerCenter} isConnectable={false} />
    <Handle type="source" position={Position.Left} id="left" style={headerCenter} isConnectable={false} />
    <Handle type="source" position={Position.Right} id="cross-right" style={{ top: "30%" }} isConnectable={false} />
    <Handle type="target" position={Position.Left} id="cross-left-in" style={{ top: "30%" }} isConnectable={false} />
    <Handle type="source" position={Position.Left} id="cross-left" style={{ top: "72%" }} isConnectable={false} />
    <Handle type="target" position={Position.Right} id="cross-right-in" style={{ top: "72%" }} isConnectable={false} />
    {onMove && <span className="posthog-flow-grip">
      <Button type="button" variant="ghost" size="icon-sm" className="posthog-flow-drag-handle nopan" aria-label={`Move ${state.title}`}
        aria-description="Use the arrow keys to move this card." title="Drag to move or use the arrow keys" onKeyDown={event => {
          const step = event.shiftKey ? 64 : 16;
          const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
          const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
          if (!dx && !dy) return;
          event.preventDefault();
          event.stopPropagation();
          onMove(dx, dy);
        }}><GripVertical size={14} aria-hidden="true" /></Button>
    </span>}
    {drilldown ? <div className="posthog-flow-target-card" data-inspected={selected || undefined} data-split-controls={Boolean(onFocus) || undefined}>
      {focusButton}
      <Button variant="ghost" type="button" size={onFocus ? "icon-sm" : undefined}
        className={onFocus ? "posthog-flow-expand-handle nodrag nopan" : "posthog-flow-open nodrag nopan"}
        data-flow-open={`${state.id}:${drilldown.id}`} aria-expanded={toggle}
        aria-label={drilldownLabel} title={onFocus ? drilldownLabel : undefined}
        onClick={drilldown.onOpen}>
        {!onFocus && (onMove ? name : face)}{toggle === true ? <ChevronDown size={16} aria-hidden="true" /> : toggle === false ? <ChevronRight size={16} aria-hidden="true" />
          : drilldown.action ? <ArrowRight size={16} aria-hidden="true" /> : <ArrowDownRight size={16} aria-hidden="true" />}
      </Button>
      {inspectSource}
    </div> : reference ? <div className="posthog-flow-reference-card" data-inspected={selected || undefined}>
      {!onMove && !onFocus && badge}
      <div>
        <Button variant="ghost" type="button" className="posthog-flow-inline-reference nodrag nopan"
          data-handoff-control={reference.control} aria-expanded={reference.expanded} onClick={reference.onOpen}>
          <span>{reference.condition} {reference.label}</span>
          {reference.expanded === true ? <ChevronDown size={12} aria-hidden="true" /> : reference.expanded === false
            ? <ChevronRight size={12} aria-hidden="true" /> : <ArrowUpRight size={12} aria-hidden="true" />}
        </Button>
        {focusButton ?? (onMove ? <strong className="posthog-flow-inline-label nopan">{state.title}</strong> : <Button variant="ghost" type="button" className="posthog-flow-inline-evidence nodrag nopan"
          data-flow-step={state.id} aria-label={`Inspect ${state.title}`} onClick={onSelect}>
          <strong>{state.title}</strong>
        </Button>)}
      </div>
      {(onMove || onFocus) && inspectSource}
    </div> : onMove || onFocus ? <div className="posthog-flow-target-card posthog-flow-leaf-card" data-inspected={selected || undefined}>
      {focusButton ?? <div className="posthog-flow-leaf-label nopan">{name}</div>}{inspectSource}
    </div> : <Button variant="outline" type="button" className="nodrag nopan" aria-pressed={selected}
      data-flow-step={state.id} data-posthog-focus={`flow-${state.id}`} aria-label={`Inspect ${state.title}`} onClick={onSelect}>
      {face}
    </Button>}
    {hasChildren && <div className="posthog-flow-child-list">
      {children?.map(child => <Button key={child.id} variant="outline" type="button" className="posthog-flow-child nodrag nopan"
        data-flow-preview={`${state.id}:${child.id}`} onClick={child.onOpen}>
        {child.condition && <span className="posthog-flow-child-condition" title={child.condition}>{child.condition.split(" · ", 1)[0]}</span>}
        <span>{child.label}</span>
        <ArrowDownRight size={14} aria-hidden="true" />
      </Button>)}
    </div>}
  </div>;
});

const Bend = memo(function Bend({ id, sourceX, sourceY, targetX, targetY, data, label, markerEnd, style }: EdgeProps<BendEdge>) {
  const lane = data?.lane ?? sourceX;
  const path = `M ${sourceX} ${sourceY} H ${lane} V ${targetY} H ${targetX}`;
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
    {label && <EdgeLabelRenderer>
      <div className="posthog-flow-label" data-loop={data?.loop || undefined} data-crossing={data?.crossing || undefined} data-dimmed={data?.dimmed || undefined}
        style={{ transform: `translate(-50%, -50%) translate(${lane}px,${(sourceY + targetY) / 2}px)` }}>{label}</div>
    </EdgeLabelRenderer>}
  </>;
});

const Transaction = memo(function Transaction({ data }: NodeProps<TransactionBox>) {
  return <div className="posthog-transaction" data-flow-region={data.kind}>{data.label}</div>;
});

const Handoff = memo(function Handoff({ id, label, data, markerEnd, style, ...endpoints }: EdgeProps<HandoffEdge>) {
  const [smoothPath, smoothX, smoothY] = getSmoothStepPath(endpoints);
  const { sourceX, sourceY, targetX, targetY } = endpoints;
  const lane = data?.lane;
  const path = lane === undefined ? smoothPath : `M ${sourceX} ${sourceY} H ${lane} V ${targetY} H ${targetX}`;
  const x = lane ?? smoothX;
  const y = lane === undefined ? smoothY : (sourceY + targetY) / 2;
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
    {data && <EdgeLabelRenderer>
      <Button type="button" variant="outline" className="posthog-flow-handoff nodrag nopan"
        data-handoff-control={`edge-${data.id}`} data-relationship={data.relationship || undefined} data-dimmed={data.dimmed || undefined}
        aria-label={data.action} onClick={() => data.onFollow(data.id)}
        style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}>
        {label}<ArrowRight size={13} aria-hidden="true" />
      </Button>
    </EdgeLabelRenderer>}
  </>;
});

const nodeTypes = { state: ControlState, transaction: Transaction };
const edgeTypes = { bend: Bend, handoff: Handoff };
const noParents = new Map<string, string>();
const noRegions: readonly FlowRegion[] = [];

export function AlgorithmGraph({ diagram, actions, selected, located, focused, onSelect, onFocusNode, onPaneClick, childPreviews, inlineReferences, drilldowns, regions,
  preserveViewport = false, viewportTarget, viewportReader, onFollowHandoff, readableOverview = false, movableParents }: {
  readonly diagram: PostHogFlowDiagram; readonly selected?: string; readonly onSelect: (state: FlowState) => void;
  readonly actions?: ReactNode;
  readonly located?: string;
  readonly focused?: string;
  readonly onFocusNode?: (id: string) => void;
  readonly onPaneClick?: () => void;
  readonly childPreviews?: ReadonlyMap<string, readonly FlowChildPreview[]>;
  readonly inlineReferences?: ReadonlyMap<string, FlowChildPreview>;
  readonly drilldowns?: ReadonlyMap<string, FlowChildPreview>;
  readonly regions?: readonly FlowRegion[];
  readonly preserveViewport?: boolean;
  readonly viewportTarget?: FlowViewportTarget;
  readonly viewportReader?: RefObject<(() => Viewport) | null>;
  readonly onFollowHandoff?: (id: string) => void;
  readonly readableOverview?: boolean;
  readonly movableParents?: ReadonlyMap<string, string>;
}) {
  const frame = useRef<HTMLElement>(null);
  const appliedTarget = useRef<typeof viewportTarget>(undefined);
  const [graph, setGraph] = useState<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const [manualOffsets, setManualOffsets] = useState<ReadonlyMap<string, FlowPoint>>(() => new Map());
  const initGraph = useCallback((instance: ReactFlowInstance<FlowNode, FlowEdge>) => {
    if (viewportReader) viewportReader.current = instance.getViewport;
    setGraph(instance);
  }, [viewportReader]);
  const layout = useMemo(() => {
    const rows = new Map<number, number>();
    const extraHeights = new Map<string, number>();
    for (const state of diagram.states) {
      const count = childPreviews?.get(state.id)?.length ?? 0;
      if (count === 0) continue;
      const height = 5 + count * 33;
      extraHeights.set(state.id, height);
      rows.set(state.y, Math.max(rows.get(state.y) ?? 0, height));
    }
    const offset = (y: number) => Array.from(rows).reduce((height, [row, extra]) => height + (row < y ? extra : 0), 0);
    const bounds = { ...diagram.bounds, height: diagram.bounds.height + offset(diagram.bounds.y + diagram.bounds.height) };
    return { extraHeights, offset, bounds };
  }, [diagram, childPreviews]);
  const initialBounds = useRef(layout.bounds);
  const automaticBounds = preserveViewport ? initialBounds.current : layout.bounds;
  const showOverview = useCallback(() => {
    if (!graph || !frame.current) return;
    const { x, y, width } = initialBounds.current;
    const zoom = .9;
    const left = Math.max(24, (frame.current.clientWidth - width * zoom) / 2);
    void graph.setViewport({ x: left - x * zoom, y: 56 - y * zoom, zoom });
  }, [graph]);
  useEffect(() => {
    if (!frame.current || !graph) return;
    const observer = new ResizeObserver(() => {
      if (!graph.viewportInitialized) return;
      if (readableOverview) showOverview();
      else void graph.fitBounds(automaticBounds, { padding: .1 });
      if (preserveViewport) observer.disconnect();
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [graph, automaticBounds, preserveViewport, readableOverview, showOverview]);
  const baseCards = useMemo(() => new Map(diagram.states.map(state => {
      const width = state.kind === "entry" ? 110 : state.kind === "return" && state.x !== 240 ? 190 : 300;
      const card: FlowCardPosition = { id: state.id, x: state.x + (300 - width) / 2, y: state.y + layout.offset(state.y),
        width, height: 56 + (layout.extraHeights.get(state.id) ?? 0) };
      return [state.id, card];
  })), [diagram.states, layout]);
  const placement = useMemo(() => placeWorkflowCards(baseCards, regions ?? noRegions, layout.bounds, movableParents ?? noParents, manualOffsets),
    [baseCards, regions, layout.bounds, movableParents, manualOffsets]);
  const fitDiagram = useCallback(() => { void graph?.fitBounds(placement.bounds, { padding: .1 }); }, [graph, placement.bounds]);
  const moveTo = useCallback((id: string, position: FlowPoint) => {
    const base = baseCards.get(id);
    if (!base) return;
    const parentId = movableParents?.get(id) ?? "";
    const baseParent = baseCards.get(parentId);
    const placedParent = placement.cards.get(parentId);
    const offset = { x: position.x - base.x - ((placedParent?.x ?? 0) - (baseParent?.x ?? 0)),
      y: position.y - base.y - ((placedParent?.y ?? 0) - (baseParent?.y ?? 0)) };
    setManualOffsets(current => {
      const previous = current.get(id);
      if (previous?.x === offset.x && previous.y === offset.y) return current;
      return new Map(current).set(id, offset);
    });
  }, [baseCards, movableParents, placement.cards]);
  const moveCards = useCallback<OnNodesChange<FlowNode>>(changes => {
    for (const change of changes) {
      if (change.type === "position" && change.position && placement.cards.has(change.id)) moveTo(change.id, change.position);
    }
  }, [moveTo, placement.cards]);
  const neighborhood = useMemo(() => {
    if (!focused) return;
    const subjects = new Set([focused]);
    for (const { id } of diagram.states) {
      for (let parent = movableParents?.get(id); parent; parent = movableParents?.get(parent)) {
        if (parent !== focused) continue;
        subjects.add(id);
        break;
      }
    }
    const visible = new Set(subjects);
    for (const { from, to } of diagram.transitions) {
      if (!subjects.has(from) && !subjects.has(to)) continue;
      visible.add(from);
      visible.add(to);
    }
    return { subjects, visible };
  }, [diagram, focused, movableParents]);
  const nodes = useMemo<FlowNode[]>(() => {
    const cards: FlowCard[] = diagram.states.map(state => {
      const { x, y, width, height } = placement.cards.get(state.id)!;
      return {
        id: state.id, type: "state", position: { x, y }, width, height, style: { pointerEvents: "auto" },
        className: neighborhood && !neighborhood.visible.has(state.id) ? "posthog-flow-dimmed" : undefined,
        draggable: Boolean(movableParents), dragHandle: movableParents ? ".posthog-flow-drag-handle" : undefined,
        data: { state, selected: state.id === selected, located: state.id === located && state.id !== selected, onSelect: () => onSelect(state),
          focused: state.id === focused, onFocus: onFocusNode ? () => onFocusNode(state.id) : undefined,
          children: childPreviews?.get(state.id), drilldown: drilldowns?.get(state.id), reference: inlineReferences?.get(state.id),
          onMove: movableParents ? (dx, dy) => moveTo(state.id, { x: x + dx, y: y + dy }) : undefined },
      };
    });
    const transaction = diagram.transaction;
    const backgrounds: TransactionBox[] = placement.regions.map((region, index) => ({
      id: region.id, type: "transaction", position: { x: region.x, y: region.y },
      width: region.width, height: region.height, zIndex: -100 + index, selectable: false,
      className: neighborhood ? "posthog-flow-dimmed" : undefined,
      style: { pointerEvents: "none" }, data: { label: region.label, kind: region.kind },
    }));
    if (transaction) backgrounds.push({
      id: "transaction", type: "transaction", position: { x: transaction.x, y: transaction.y + layout.offset(transaction.y) },
      width: transaction.width,
      height: transaction.height + layout.offset(transaction.y + transaction.height) - layout.offset(transaction.y),
      zIndex: -1, selectable: false, style: { pointerEvents: "none" },
      className: neighborhood ? "posthog-flow-dimmed" : undefined,
      data: { label: "One database transaction" },
    });
    return [...backgrounds, ...cards];
  }, [diagram, onSelect, onFocusNode, selected, located, focused, childPreviews, inlineReferences, drilldowns, layout, placement, movableParents, moveTo, neighborhood]);
  useEffect(() => {
    if (!viewportTarget || appliedTarget.current === viewportTarget || !graph?.viewportInitialized || !frame.current) return;
    if ("overview" in viewportTarget) {
      appliedTarget.current = viewportTarget;
      showOverview();
      return;
    }
    if ("fit" in viewportTarget) {
      appliedTarget.current = viewportTarget;
      fitDiagram();
      return;
    }
    if ("viewport" in viewportTarget) {
      appliedTarget.current = viewportTarget;
      void graph.setViewport(viewportTarget.viewport);
      return;
    }
    if (viewportTarget.neighborhood && neighborhood) {
      const bounds = getNodesBounds(nodes.filter(node => neighborhood.visible.has(node.id)));
      const { clientWidth, clientHeight } = frame.current;
      appliedTarget.current = viewportTarget;
      void graph.setViewport(getViewportForBounds(bounds, clientWidth, clientHeight, .25, graph.getZoom(), .12));
      return;
    }
    if (viewportTarget.preferOverview) {
      const overview = getViewportForBounds(layout.bounds, frame.current.clientWidth, frame.current.clientHeight, .25, 1.35, .1);
      if (overview.zoom >= .72) {
        appliedTarget.current = viewportTarget;
        void graph.setViewport(overview);
        return;
      }
    }
    const node = nodes.find(node => node.type === "state" && node.id === viewportTarget.id)
      ?? nodes.find(node => node.type === "state");
    if (!node) return;
    if (viewportTarget.anchor) {
      const { x, y, viewport } = viewportTarget.anchor;
      void graph.setViewport({
        zoom: viewport.zoom,
        x: viewport.x + (x - node.position.x) * viewport.zoom,
        y: viewport.y + (y - node.position.y) * viewport.zoom,
      });
      appliedTarget.current = viewportTarget;
      return;
    }
    const region = placement.regions.find(region => region.id === `expanded-${node.id}`);
    const zoom = viewportTarget.keepZoom ? graph.getZoom() : Math.max(.9, Math.min(1.2, graph.getZoom()));
    const viewWidth = frame.current.clientWidth / zoom;
    const viewHeight = frame.current.clientHeight / zoom;
    const padding = 20 / zoom;
    const x = region && region.width + 2 * padding <= viewWidth
      ? region.x + region.width / 2 : node.position.x + (node.width ?? 0) / 2;
    const y = region
      ? region.y + Math.min(region.height / 2, viewHeight / 2 - padding) : node.position.y + (node.height ?? 0) / 2;
    void graph.setViewport({ x: frame.current.clientWidth / 2 - x * zoom, y: frame.current.clientHeight / 2 - y * zoom, zoom });
    appliedTarget.current = viewportTarget;
  }, [fitDiagram, graph, layout.bounds, nodes, neighborhood, placement.regions, showOverview, viewportTarget]);
  const edges = useMemo<FlowEdge[]>(() => diagram.transitions.map(edge => {
    const transition = routeMovedEdge(edge, baseCards, placement.cards);
    const loop = transition.route === "loop";
    const skip = transition.route === "skip";
    const sideExit = transition.route === "side";
    const merge = transition.route === "merge";
    const crossing = transition.across;
    const handoff = onFollowHandoff ? transition.handoff : undefined;
    const dimmed = Boolean(neighborhood && !neighborhood.subjects.has(transition.from) && !neighborhood.subjects.has(transition.to));
    const color = loop || handoff || edge.across || transition.relationship ? "var(--scheme-action)" : "var(--edge)";
    const common: Edge = {
      id: `${transition.from}-${transition.to}`, source: transition.from, target: transition.to,
      sourceHandle: crossing ? `cross-${crossing}` : loop ? "left" : skip || sideExit ? "right" : "bottom",
      targetHandle: crossing ? `cross-${crossing === "right" ? "left" : "right"}-in`
        : loop || sideExit ? "left-in" : skip || merge ? "right-in" : "top",
      label: transition.label, selectable: false,
      className: dimmed ? "posthog-flow-dimmed" : undefined,
      style: { stroke: color, strokeWidth: loop ? 2.2 : 1.5, strokeDasharray: transition.relationship ? "6 4" : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 17, height: 17 },
      labelStyle: { fill: "var(--scheme-ink)", fontSize: 12 },
      labelBgPadding: [5, 3], labelBgStyle: { fill: "var(--scheme-paper)", fillOpacity: 1 },
    };
    if (handoff && onFollowHandoff) return { ...common, type: "handoff", data: { ...handoff, onFollow: onFollowHandoff,
      relationship: transition.relationship, lane: transition.relationship ? transition.lane : undefined, dimmed } };
    return loop || skip || merge || crossing
      ? { ...common, type: "bend", data: { lane: transition.lane ?? (loop ? 74 : 613), loop, crossing: Boolean(edge.across), dimmed } }
      : { ...common, type: "smoothstep" };
  }), [diagram, onFollowHandoff, baseCards, placement.cards, neighborhood]);
  return <section ref={frame} className="posthog-flow" aria-label="Algorithm control flow">
    <ReactFlow<FlowNode, FlowEdge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      aria-label={`${diagram.title} control-flow graph`} onInit={initGraph} onNodesChange={movableParents ? moveCards : undefined} onPaneClick={onPaneClick}
      minZoom={.25} maxZoom={1.35} nodesConnectable={false} nodesDraggable={false}
      nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} zoomOnDoubleClick={false}
      autoPanOnNodeDrag={false}
      proOptions={{ hideAttribution: true }}>
      <Controls showInteractive={false} showFitView={false}>
        <ControlButton type="button" title="Fit control flow" aria-label="Fit control flow" onClick={fitDiagram}>
          <Maximize size={12} aria-hidden="true" />
        </ControlButton>
      </Controls>
    </ReactFlow>
    {actions && <div className="posthog-flow-actions">{actions}</div>}
  </section>;
}

/** Explores components and the pinned control flow for one real PostHog merge. */
export function PostHogPurgeReview() {
  const [side, setSide] = useState<RevisionSide>("after");
  const [view, setView] = useState<View>("overview");
  const [selected, setSelected] = useState<(Explanation & { readonly id?: string }) | null>(null);
  const workspace = useRef<HTMLElement>(null);
  const restoreFocus = useRef<string | null>(null);
  const component = view === "overview" || view === "algorithm" ? null : purgeComponents.find(item => item.id === view);
  const comparison = flowComparison[side];
  const levels = component ? [overview, components[component.id]] : view === "algorithm" ? [overview, components.purge, algorithm] : [overview];

  useLayoutEffect(() => {
    const target = restoreFocus.current && workspace.current?.querySelector<HTMLElement>(restoreFocus.current);
    if (target) target.focus({ preventScroll: true });
    restoreFocus.current = null;
  }, [view, selected]);

  function go(next: View, focus = "[data-review-title]") {
    if (next === view) return;
    restoreFocus.current = focus;
    setSelected(null);
    setView(next);
  }

  function back() {
    if (view === "algorithm") go("purge", "[data-open-algorithm]");
    else if (component) go("overview", `[data-open-component="${component.id}"]`);
  }

  function closeSource() {
    restoreFocus.current = selected?.id ? `[data-flow-step="${selected.id}"]` : "[data-review-title]";
    setSelected(null);
  }

  function selectRevision(next: RevisionSide) {
    setSide(next);
    setSelected(next !== side && selected?.id
      ? flowComparison[next].states.find(state => state.id === selected.id) ?? null : next === side ? selected : null);
  }

  const relatedComponent: PurgeComponentId = component?.id === "purge" ? "database" : "purge";

  return <main className="narys posthog-review" data-direction="light" data-look="carbon" data-schematic
    ref={workspace} aria-label="PostHog merge walkthrough" onKeyDown={event => {
      if (event.key === "Escape") { if (selected) closeSource(); else back(); }
    }}>
    <WorkspaceProjectBar repository={postHogMerge.repository} branch={postHogMerge.branch}
      actions={<Button asChild variant="outline" size="sm"><a href={postHogMerge.url} target="_blank" rel="noreferrer">Open PR on GitHub</a></Button>} />
    <WalkthroughNavigation levels={levels} mergeId={postHogMerge.id} revisions={postHogMerge.commits} side={side}
      backLabel={view === "algorithm" ? "Back to Event-property cleanup" : component ? "Back to System overview" : undefined}
      onBack={back} onLevel={id => id === "purge" ? go("purge", "[data-open-algorithm]") : go("overview")}
      onSide={selectRevision} />
    <div className="stage posthog-stage" data-inspector={Boolean(selected) || undefined}>
      <header className="posthog-heading">
        <h1 data-review-title tabIndex={-1}>{view === "algorithm" ? comparison.title : component?.label ?? "Event-property deletion"}</h1>
        <p>{view === "algorithm" ? comparison.summary : component?.role
          ?? (side === "after" ? "A dedicated step removes event properties in batches before deleting Team rows."
            : "The Team row cascade handles event-property cleanup.")}</p>
      </header>
      {view === "overview" && <section className="posthog-architecture" aria-label="Component overview">
        {purgeComponents.map(({ id, label, role }, index) => {
          const Symbol = symbols[id];
          return <article className="posthog-component-card" key={id}>
            <Button variant="ghost" type="button" aria-label={`Open ${label}`} data-open-component={id} onClick={() => go(id)}>
              <Symbol size={20} aria-hidden="true" /><span><strong>{label}</strong><small>{role}</small></span>
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
            <ul>{componentSteps[side][id].map(step => <li key={step.title}>{step.title}</li>)}</ul>
            {index < purgeComponents.length - 1 && <ArrowRight aria-hidden="true" size={21} className="posthog-component-link" />}
          </article>;
        })}
      </section>}
      {component && <section className="posthog-component-focus" aria-label={component.label}>
        {componentSteps[side][component.id].map(step => <Button key={step.title} variant="outline" type="button"
          aria-pressed={selected?.title === step.title} onClick={() => { restoreFocus.current = "[data-source-title]"; setSelected(step); }}>
          <span><strong>{step.title}</strong><small>{step.detail}</small></span><ArrowRight size={16} aria-hidden="true" />
        </Button>)}
        <div className="posthog-component-actions">
          {component.id === "purge" && <Button variant="default" data-open-algorithm type="button" onClick={() => go("algorithm")}>
            Open control flow <ArrowRight size={16} aria-hidden="true" />
          </Button>}
          <Button variant="outline" type="button" onClick={() => go(relatedComponent)}>Open {components[relatedComponent].label}</Button>
        </div>
      </section>}
      {view === "algorithm" && <AlgorithmGraph key={side} diagram={comparison} selected={selected?.id}
        onSelect={state => { restoreFocus.current = "[data-source-title]"; setSelected(state); }} />}
      {selected && <Inspector title={selected.title} onDismiss={closeSource} titleRef={element => {
        if (element) element.dataset.sourceTitle = "";
      }} leading={<span className="inspector-category">Pinned source</span>}>
        <div className="detail-section"><p>{selected.detail}</p><EvidenceStatus kind="supported">Supported by source</EvidenceStatus></div>
        <EvidenceDisclosure key={`${side}-${selected.title}`} revision={postHogMerge.commits[side]}
          evidence={{ kind: "available", excerpts: selected.sources, expanded: true }} />
      </Inspector>}
    </div>
  </main>;
}
