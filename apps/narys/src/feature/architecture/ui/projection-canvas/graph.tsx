'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  getBezierPath,
  getViewportForBounds,
  useUpdateNodeInternals,
  type EdgeProps,
  type NodeProps,
  type OnNodesChange,
  type ReactFlowInstance,
  type Viewport,
  type XYPosition,
} from '@xyflow/react';
import { Circle } from 'lucide-react';
import { CanvasNodeCard } from '../repository-canvas/narys-repository/Components/CanvasNode';
import { CanvasRegionFrame } from '../repository-canvas/narys-repository/Components/CanvasRegion';
import '../repository-canvas/posthog-purge-review.css';
import '../repository-canvas/expandable-workflow.css';
import { Button } from '../repository-canvas/narys-repository/Primitives/Button';
import type { GraphScene } from '../../../../../../../docs/design/projection/contract/generated/model';
import type { SceneAction, Selection } from './contracts';
import { humanize } from './presentation';
import type { toReactFlow, CanvasEdge, CanvasNode } from './react-flow-adapter';

interface GraphControls {
  readonly select: (selection: Selection | null) => void;
  readonly open: (action: SceneAction) => void;
  readonly actions: ReadonlyMap<string, SceneAction>;
  readonly icons: Readonly<Record<string, string>>;
}

const ControlsContext = createContext<
  | (GraphControls & {
      readonly focused: string | null;
      readonly focus: (id: string) => void;
      readonly move: (id: string, dx: number, dy: number) => void;
    })
  | null
>(null);

export function ProjectionGlyph({ icon }: { readonly icon: string | undefined }) {
  return (
    <span className="projection-node-icon" aria-hidden="true">
      {icon ? (
        <span
          className="projection-icon-mask"
          style={{ '--projection-icon': `url("${icon}")` } as CSSProperties}
        />
      ) : (
        <Circle />
      )}
    </span>
  );
}

export const cardKinds = {
  StructuralComponent: 'action',
  Resource: 'schema',
  Operation: 'call',
  Callable: 'call',
  Sequence: 'subflow',
  Loop: 'loop',
  Decision: 'decision',
  Selection: 'decision',
  BranchRegion: 'subflow',
  ExceptionBoundary: 'throw',
  Action: 'action',
  ControlTransfer: 'continue',
  Summary: 'subflow',
  BoundaryReference: 'call',
  ControlPoint: 'entry',
} as const;

function NodeCard({ data, selected }: NodeProps<CanvasNode>) {
  const controls = useContext(ControlsContext);
  const { projection: node, ports, presentation, horizontal, cardWidth, cardHeight } = data;
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    updateNodeInternals(node.id);
  }, [node.id, ports, cardWidth, cardHeight, updateNodeInternals]);
  const action = controls?.actions.get(node.id);
  const expanded = node.identity === 'primary' && node.mode === 'expanded';
  const incoming = ports.filter((port) => port.direction === 'in');
  const outgoing = ports.filter((port) => port.direction === 'out');
  const kind =
    node.variant === 'return'
      ? 'return'
      : node.variant === 'throw' || node.variant === 'catch'
        ? 'throw'
        : node.variant === 'await'
          ? 'wait'
          : node.variant === 'invocation'
            ? 'call'
            : node.identity === 'alias' && node.recordKind === 'ControlPoint'
              ? 'entry'
              : cardKinds[node.kind];
  const handles = (
    <>
      {[incoming, outgoing].flatMap((side) =>
        side.map((port, index) => {
          const input = port.direction === 'in';
          const offset = `${((index + 1) / (side.length + 1)) * 100}%`;
          const position = horizontal
            ? input
              ? Position.Left
              : Position.Right
            : input
              ? Position.Top
              : Position.Bottom;
          return (
            <Handle
              id={port.id}
              key={port.id}
              type={input ? 'target' : 'source'}
              position={position}
              isConnectable={false}
              aria-hidden="true"
              className="projection-port"
              data-port-id={port.id}
              data-reason={port.reason}
              style={horizontal ? { top: offset } : { left: offset }}
            />
          );
        }),
      )}
      <Handle
        type="target"
        position={horizontal ? Position.Left : Position.Top}
        isConnectable={false}
        aria-hidden="true"
        className="projection-graphical-anchor"
        style={horizontal ? { top: cardHeight / 2 } : undefined}
      />
      <Handle
        type="source"
        position={horizontal ? Position.Right : Position.Bottom}
        isConnectable={false}
        aria-hidden="true"
        className="projection-graphical-anchor"
        style={horizontal ? { top: cardHeight / 2, left: cardWidth, right: 'auto' } : undefined}
      />
    </>
  );
  const inspect = () => controls?.select({ kind: 'node', id: node.id });

  return (
    <div
      className="projection-node"
      data-tone={presentation.tone}
      data-kind={node.kind}
      data-placement-id={node.id}
      data-parent-placement={node.identity === 'primary' ? node.parentNodeId : undefined}
      data-mode={expanded ? 'expanded' : 'compact'}
    >
      {expanded && (
        <div className="projection-region-backdrop">
          <CanvasRegionFrame
            label={node.label}
            kind={node.kind === 'Loop' ? 'loop' : 'subflow'}
            headerAttached
          />
        </div>
      )}
      <div
        className="projection-card-size"
        style={expanded ? { width: cardWidth, height: cardHeight } : undefined}
      >
        <CanvasNodeCard
          state={{ id: node.id, title: node.label, kind, kindLabel: presentation.label }}
          selected={selected}
          focused={controls?.focused === node.id}
          located={false}
          onSelect={inspect}
          onFocus={action ? () => controls?.focus(node.id) : undefined}
          onMove={kind === 'entry' ? undefined : (dx, dy) => controls?.move(node.id, dx, dy)}
          drilldown={
            action
              ? {
                  id: action.destination.sceneId ?? node.id,
                  label: node.label,
                  action: action.label,
                  expanded:
                    action.disclosureExpanded ??
                    (action.treatment === 'inline' ? expanded : undefined),
                  onOpen: () => controls?.open(action),
                }
              : undefined
          }
          glyph={<ProjectionGlyph icon={controls?.icons[presentation.icon]} />}
          handles={null}
        />
      </div>
      {handles}
    </div>
  );
}

function EdgeLine(props: EdgeProps<CanvasEdge>) {
  const {
    id,
    data,
    source,
    target,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    selected,
  } = props;
  const controls = useContext(ControlsContext);
  const marker = useId();
  if (!data) return null;
  const { presentation, lane, parallel, horizontal, track } = data;
  const qualifier = data.projection.kind === 'control-flow' ? data.projection.qualifier : undefined;
  const visibleLabel =
    qualifier?.cleanup &&
    (qualifier.transitionKind === 'finally-enter' || qualifier.transitionKind === 'finally-resume')
      ? `${qualifier.transitionKind === 'finally-enter' ? 'Entry' : 'Resume'} · ${qualifier.cleanup.token}`
      : presentation.label;
  let [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const primaryDistance = horizontal ? targetX - sourceX : targetY - sourceY;
  if (track || primaryDistance < 0 || source === target) {
    const offset = 16 + ((track?.index ?? 0) % 7) * 5;
    if (horizontal) {
      const rail = track?.rail ?? Math.min(sourceY, targetY) - offset;
      path = `M ${sourceX} ${sourceY} h ${offset} V ${rail} H ${targetX - offset} V ${targetY} H ${targetX}`;
      labelY = rail;
    } else {
      const rail =
        track?.rail ?? Math.max(sourceX, targetX) + offset + (source === target ? 120 : 0);
      path = `M ${sourceX} ${sourceY} v ${offset} H ${rail} V ${targetY - offset} H ${targetX} V ${targetY}`;
      labelX = rail;
      labelY =
        (sourceY + targetY) / 2 + (parallel > 1 ? lane * 30 : (((track?.index ?? 0) % 5) - 2) * 28);
    }
  } else if (parallel > 1) {
    const separation = lane * 27;
    if (horizontal) {
      const mid = (sourceX + targetX) / 2 + separation;
      path = `M ${sourceX} ${sourceY} C ${mid} ${sourceY}, ${mid} ${targetY}, ${targetX} ${targetY}`;
      labelX = mid;
      labelY += separation;
    } else {
      const mid = (sourceY + targetY) / 2 + separation;
      path = `M ${sourceX} ${sourceY} C ${sourceX} ${mid}, ${targetX} ${mid}, ${targetX} ${targetY}`;
      labelX += separation;
      labelY = mid;
    }
  }
  if (!track && !horizontal && qualifier?.transitionKind === 'finally-resume') {
    labelX = targetX;
    labelY = targetY - 25 - (parallel > 1 ? (lane + (parallel - 1) / 2) * 24 : 0);
  } else if (!track && !horizontal && parallel === 1 && visibleLabel) {
    labelY -= 12;
  }
  return (
    <>
      <g
        className="projection-edge"
        data-tone={presentation.tone}
        data-pattern={presentation.pattern}
        data-selected={selected}
        data-relationship-id={id}
      >
        <defs>
          <marker
            id={marker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 1 1 L 9 5 L 1 9" />
          </marker>
        </defs>
        <BaseEdge id={id} path={path} markerEnd={`url(#${marker})`} interactionWidth={12} />
      </g>
      {presentation.label && (!data.denseException || selected) && (
        <EdgeLabelRenderer>
          <div
            className="projection-edge-label-wrap"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <Button
              className="projection-edge-label nodrag nopan"
              variant="ghost"
              size="xs"
              data-tone={presentation.tone}
              data-selected={selected}
              data-selection-id={id}
              aria-label={`Inspect ${presentation.name}: ${data.sourceLabel} to ${data.targetLabel}`}
              title={presentation.label}
              onClick={() => controls?.select({ kind: 'edge', id })}
            >
              {visibleLabel}
            </Button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { projection: NodeCard };
const edgeTypes = { projection: EdgeLine };
export function ProjectionGraph({
  scene,
  graph,
  context,
  selection,
  start,
  offsets,
  onReady,
  onMove,
  onOffsets,
}: {
  readonly scene: GraphScene;
  readonly graph: ReturnType<typeof toReactFlow>;
  readonly context: GraphControls;
  readonly selection: Selection | null;
  readonly start: Viewport | null;
  readonly offsets: Readonly<Record<string, XYPosition>>;
  readonly onReady: (instance: ReactFlowInstance<CanvasNode, CanvasEdge>, fit: () => void) => void;
  readonly onMove: (viewport: Viewport) => void;
  readonly onOffsets: (value: Readonly<Record<string, XYPosition>>) => void;
}) {
  const flow = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const latestGraph = useRef(graph);
  useEffect(() => {
    latestGraph.current = graph;
  }, [graph]);
  const [focused, setFocused] = useState<string | null>(null);
  const offsetRef = useRef(offsets);
  const [offsetsById, setOffsetsById] = useState(offsets);

  function fit(initialOverview = false) {
    const api = flow.current;
    const area = surface.current;
    if (!api || !area?.clientWidth || !area.clientHeight) return;
    const arranged = latestGraph.current.bounds;
    const placed = api.getNodesBounds(api.getNodes());
    const x = Math.min(arranged.x, placed.x);
    const y = Math.min(arranged.y, placed.y);
    const width = Math.max(arranged.x + arranged.width, placed.x + placed.width) - x;
    const height = Math.max(arranged.y + arranged.height, placed.y + placed.height) - y;
    const fitted = getViewportForBounds(
      { x, y, width, height },
      area.clientWidth,
      area.clientHeight,
      0.08,
      1.18,
      '36px',
    );
    if (initialOverview) {
      const zoom = Math.min(fitted.zoom, 1);
      void api.setViewport({
        x: 36 - x * zoom,
        y: Math.max(36, area.clientHeight * 0.14) - y * zoom,
        zoom,
      });
      return;
    }
    void api.setViewport(fitted);
  }
  function focus(id: string) {
    if (focused === id) {
      setFocused(null);
      return;
    }
    const node = flow.current?.getInternalNode(id);
    if (!node || !flow.current) return;
    const { x, y } = node.internals.positionAbsolute;
    void flow.current.setCenter(x + node.data.cardWidth / 2, y + node.data.cardHeight / 2, {
      zoom: flow.current.getZoom(),
    });
    setFocused(id);
  }

  function recordOffsets(value: Readonly<Record<string, XYPosition>>) {
    offsetRef.current = value;
    setOffsetsById(value);
    onOffsets(value);
  }

  function move(id: string, dx: number, dy: number) {
    const position = offsetRef.current[id] ?? { x: 0, y: 0 };
    recordOffsets({ ...offsetRef.current, [id]: { x: position.x + dx, y: position.y + dy } });
  }

  const drag: OnNodesChange<CanvasNode> = (changes) => {
    const next = { ...offsetRef.current };
    let updated = false;
    for (const change of changes) {
      if (change.type !== 'position' || !change.position) continue;
      const base = graph.nodes.find(({ id }) => id === change.id)?.position;
      if (!base) continue;
      next[change.id] = { x: change.position.x - base.x, y: change.position.y - base.y };
      updated = true;
    }
    if (updated) recordOffsets(next);
  };

  const nodes = useMemo(
    () =>
      graph.nodes.map((node) => {
        const offset = offsetsById[node.id];
        return {
          ...node,
          ...(offset
            ? { position: { x: node.position.x + offset.x, y: node.position.y + offset.y } }
            : {}),
          selected: selection?.kind === 'node' && selection.id === node.id,
        };
      }),
    [graph, selection, offsetsById],
  );
  const edges = useMemo(
    () =>
      graph.edges.map((edge) =>
        selection?.kind === 'edge' && selection.id === edge.id ? { ...edge, selected: true } : edge,
      ),
    [graph, selection],
  );

  return (
    <ControlsContext.Provider value={{ ...context, focused, focus, move }}>
      <ReactFlow<CanvasNode, CanvasEdge>
        ref={surface}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={drag}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        selectNodesOnDrag={false}
        deleteKeyCode={null}
        minZoom={0.08}
        maxZoom={2.2}
        zoomOnDoubleClick={false}
        autoPanOnNodeFocus={false}
        {...(start ? { defaultViewport: start } : {})}
        onInit={(instance) => {
          if (flow.current) return;
          flow.current = instance;
          onReady(instance, () => fit());
          if (start) void instance.setViewport(start);
          else
            fit(
              scene.request.mode === 'architecture' && scene.request.expandedNodeIds.length === 0,
            );
        }}
        onViewportChange={onMove}
        onPaneClick={() => context.select(null)}
        onEdgeClick={(_, edge) => context.select({ kind: 'edge', id: edge.id })}
        aria-label={`${humanize(scene.request.mode)} canvas`}
      >
        <Background gap={20} size={1} className="projection-grid" />
      </ReactFlow>
    </ControlsContext.Provider>
  );
}
