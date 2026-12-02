import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowRight, Focus, Minus, Plus, ScanLine } from "lucide-react";
import { Handle, MarkerType, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps, type ReactFlowInstance, type Rect, type Viewport } from "@xyflow/react";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { EvidenceDisclosure, EvidenceStatus } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { Button } from "./components/ui/button";
import { Inspector } from "./Inspector";
import { nextPrefetchWalkthrough } from "./next-prefetch-walkthrough";
import type { ObservationPresentation } from "./presentation";
import type { RevisionSide } from "./RevisionSwitch";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import "./continuous-canvas.css";

type ComponentId = "link" | "cache" | "render";
type DetailId = "mode" | "request" | "response" | "dispatch";
type Detail = { readonly id: DetailId; readonly label: string; readonly value: ObservationPresentation };
type Selection = { readonly component: ComponentId; readonly detail: DetailId };
type ReturnPoint = { readonly camera: Viewport; readonly component: ComponentId };
type ComponentCard = Node<{
  readonly label: string;
  readonly responsibility: string;
  readonly details: readonly Detail[];
  readonly focused: boolean;
  readonly surrounding: boolean;
  readonly selected?: DetailId;
  readonly onEnter: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly onInspect: (id: DetailId) => void;
}, "component">;
type CanvasInstance = ReactFlowInstance<ComponentCard, Edge>;

const { workspace, handoff } = nextPrefetchWalkthrough;
const merge = workspace.initial.merges[0];
const commits = { before: merge.revisions.before.commit, after: merge.revisions.after.commit };
const componentIds: readonly ComponentId[] = ["link", "cache", "render"];
const boxes: Record<ComponentId, Rect> = {
  link: { x: 0, y: 0, width: 360, height: 290 },
  cache: { x: 525, y: 0, width: 360, height: 290 },
  render: { x: 525, y: 410, width: 360, height: 290 },
};
const overviewBox = { x: 0, y: 0, width: 885, height: 700 };

function detailsFor(component: ComponentId, side: RevisionSide): readonly Detail[] {
  const observations = merge.revisions[side].map?.observations;
  const steps = handoff.revisions[side].steps;
  const mode = observations?.link;
  const dispatch = observations?.render;
  const request = steps.find(step => step.id === "request")?.observation;
  const response = steps.find(step => step.id === "response")?.observation;
  if (component === "link") return mode ? [{ id: "mode", label: "Choose prefetch strategy", value: mode }] : [];
  if (component === "cache") return [
    ...(request ? [{ id: "request", label: "Send prefetch request", value: request } as const] : []),
    ...(response ? [{ id: "response", label: "Read response status", value: response } as const] : []),
  ];
  return [
    ...(dispatch ? [{ id: "dispatch", label: "Select renderer", value: dispatch } as const] : []),
    ...(response ? [{ id: "response", label: "Describe the response", value: response } as const] : []),
  ];
}

function FramedComponent({ id, data }: NodeProps<ComponentCard>) {
  return <article className="continuous-frame" aria-label={data.label}
    data-focused={data.focused || undefined} data-surrounding={data.surrounding || undefined}>
    <Handle type="target" id="left" position={Position.Left} isConnectable={false} />
    <Handle type="target" id="top" position={Position.Top} isConnectable={false} />
    <Handle type="source" id="right" position={Position.Right} isConnectable={false} />
    <Handle type="source" id="bottom" position={Position.Bottom} isConnectable={false} />
    <Button variant="ghost" type="button" className="continuous-enter nodrag nopan" data-continuous-entry={id}
      aria-label={data.focused ? data.label + " in focus" : `Zoom into ${data.label}`}
      aria-pressed={data.focused} onClick={data.onEnter}>
      <span><strong>{data.label}</strong><small>{data.responsibility}</small></span>
      <ScanLine size={20} aria-hidden="true" />
    </Button>
    <div className="continuous-detail" inert={!data.focused} aria-hidden={!data.focused || undefined}>
      {data.details.map(detail => <Button key={detail.id} variant="outline" type="button"
        className="nodrag nopan" data-continuous-detail={detail.id} aria-label={`Inspect ${detail.label}`}
        aria-pressed={data.selected === detail.id} onClick={() => data.onInspect(detail.id)}>
        <span><strong>{detail.label}</strong><small>{detail.value.title}</small></span>
        <ArrowRight size={15} aria-hidden="true" />
      </Button>)}
    </div>
  </article>;
}

const nodeTypes = { component: FramedComponent };
const edges: Edge[] = workspace.initial.map.relationships.map(link => ({
  id: link.id,
  source: link.from,
  sourceHandle: link.route === "across" ? "right" : "bottom",
  target: link.to,
  targetHandle: link.route === "across" ? "left" : "top",
  label: link.label,
  type: "smoothstep",
  selectable: false,
  style: { stroke: "var(--edge)", strokeWidth: 1.5 },
  labelStyle: { fill: "var(--text)", fontSize: 13 },
  labelBgStyle: { fill: "var(--canvas)", fillOpacity: 1 },
  labelBgPadding: [6, 3],
  markerEnd: { type: MarkerType.ArrowClosed, color: "var(--edge)", width: 16, height: 16 },
}));

/** Moves one live graph camera between overview and component detail. */
export function ContinuousCanvas() {
  const [active, setActive] = useState<ComponentId | null>(null);
  const [side, setSide] = useState<RevisionSide>("after");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [zoom, setZoom] = useState(100);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const evidenceTitle = useRef<HTMLHeadingElement>(null);
  const diagram = useRef<CanvasInstance>(null);
  const home = useRef<ReturnPoint>(null);
  const pointer = useRef(false);
  const requestedFocus = useRef<string | null>(null);
  const activeScope = workspace.scopes.find(scope => scope.componentId === active);
  const levels = activeScope ? [workspace.scopes[0], activeScope] : [workspace.scopes[0]];
  const currentDetail = selected ? detailsFor(selected.component, side).find(detail => detail.id === selected.detail) : undefined;

  useLayoutEffect(() => {
    const selector = requestedFocus.current;
    if (selector) stage.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    requestedFocus.current = null;
  }, [active, selected]);

  function cameraFor(rect: Rect, focused: boolean): Viewport {
    const width = stage.current?.clientWidth ?? 960;
    const height = stage.current?.clientHeight ?? 625;
    const margin = focused ? 52 : 44;
    const scale = Math.max(.2, Math.min(focused ? 1.6 : 1.05,
      (width - margin) / rect.width, (height - margin) / rect.height));
    return {
      x: (width - rect.width * scale) / 2 - rect.x * scale,
      y: (height - rect.height * scale) / 2 - rect.y * scale,
      zoom: scale,
    };
  }

  function move(camera: Viewport, animate: boolean) {
    const duration = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 250 : 0;
    if (!duration) setZoom(Math.round(camera.zoom * 100));
    void diagram.current?.setViewport(camera, { duration, interpolate: "linear" });
  }

  function enter(component: ComponentId, event: MouseEvent<HTMLButtonElement>) {
    if (!diagram.current || active === component) return;
    home.current ??= { camera: diagram.current.getViewport(), component };
    setActive(component);
    setSelected(null);
    move(cameraFor(boxes[component], true), event.detail > 0);
  }

  function back(animate: boolean) {
    const point = home.current;
    if (!point) return;
    home.current = null;
    requestedFocus.current = `[data-continuous-entry="${point.component}"]`;
    setActive(null);
    setSelected(null);
    move(point.camera, animate);
  }

  function closeEvidence() {
    if (selected) requestedFocus.current = `[data-continuous-detail="${selected.detail}"]`;
    setSelected(null);
  }

  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selected) closeEvidence();
      else back(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  });

  const nodes = componentIds.flatMap(id => {
    const component = workspace.nodes.find(node => node.id === id);
    if (!component) return [];
    const { x, y, width, height } = boxes[id];
    return [{
      id, type: "component", position: { x, y }, width, height, selectable: false,
      data: {
        label: component.name, responsibility: component.role, details: detailsFor(id, side),
        focused: active === id, surrounding: active !== null && active !== id,
        selected: selected?.component === id ? selected.detail : undefined,
        onEnter: (event: MouseEvent<HTMLButtonElement>) => enter(id, event),
        onInspect: (detail: DetailId) => {
          setSelected({ component: id, detail });
          requestAnimationFrame(() => evidenceTitle.current?.focus({ preventScroll: true }));
        },
      },
    } satisfies ComponentCard];
  });

  return <main className="narys continuous-workspace" data-direction="light" data-look="carbon" data-schematic
    onClickCapture={event => { pointer.current = event.detail > 0; }}
    aria-label="Continuous Next.js architecture canvas">
    <WorkspaceProjectBar repository={workspace.repository} branch={workspace.branch} />
    <WalkthroughNavigation levels={levels} mergeId={merge.id} revisions={commits}
      side={side} backLabel={active ? "Zoom out to the overview" : undefined}
      onBack={() => back(pointer.current)} onLevel={() => back(pointer.current)} onSide={setSide} />
    <div className="stage continuous-stage" ref={stage} data-ready={ready || undefined}>
      <ReactFlow<ComponentCard, Edge>
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        aria-label="Next.js prefetch component map"
        minZoom={.2} maxZoom={2.4} nodesDraggable={false} nodesConnectable={false}
        nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
        onInit={instance => {
          diagram.current = instance;
          move(cameraFor(overviewBox, false), false);
          setReady(true);
        }}
        onMoveEnd={(_, viewport) => setZoom(Math.round(viewport.zoom * 100))}
      >
        <MiniMap<ComponentCard> className="continuous-minimap" position="bottom-left"
          ariaLabel="System overview and current camera area" style={{ width: 128, height: 98 }}
          nodeColor={node => node.id === active ? "var(--scheme-action)" : "var(--scheme-rule)"}
          maskColor="rgba(25, 38, 52, .16)" maskStrokeColor="var(--scheme-action)" maskStrokeWidth={2} />
      </ReactFlow>
      <div className="map-tools continuous-tools" role="group" aria-label="Canvas zoom">
        <Button variant="ghost" size="icon-sm" type="button" aria-label="Zoom out" title="Zoom out" onClick={() => void diagram.current?.zoomOut()}><Minus size={16} aria-hidden="true" /></Button>
        <span className="canvas-zoom-scale" title="Canvas zoom">{zoom}%</span>
        <Button variant="ghost" size="icon-sm" type="button" aria-label="Zoom in" title="Zoom in" onClick={() => void diagram.current?.zoomIn()}><Plus size={16} aria-hidden="true" /></Button>
        <Button variant="ghost" size="icon-sm" type="button" aria-label="Fit current view" title="Fit current view"
          onClick={() => move(cameraFor(active ? boxes[active] : overviewBox, Boolean(active)), pointer.current)}><Focus size={16} aria-hidden="true" /></Button>
      </div>
      {currentDetail && <Inspector title={currentDetail.label} titleRef={evidenceTitle}
        leading={<span className="inspector-category">Architecture evidence</span>} onDismiss={closeEvidence}>
        <div className="detail-section">
          <p>{currentDetail.value.description}</p>
          {currentDetail.value.confidence && <EvidenceStatus kind={currentDetail.value.confidence}>
            {currentDetail.value.confidence === "supported" ? "Supported by source" : "Unconfirmed"}
          </EvidenceStatus>}
        </div>
        <EvidenceDisclosure key={`${side}-${currentDetail.id}`} revision={commits[side]}
          evidence={currentDetail.value.evidence?.kind === "available"
            ? { ...currentDetail.value.evidence, expanded: true } : currentDetail.value.evidence} />
      </Inspector>}
    </div>
  </main>;
}
