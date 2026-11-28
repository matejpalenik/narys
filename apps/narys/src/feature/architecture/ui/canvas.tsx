'use client';

import '@xyflow/react/style.css';
import {
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useReactFlow,
  getSmoothStepPath,
  getViewportForBounds,
  type Edge,
  type EdgeProps,
  type ReactFlowInstance,
  type Viewport,
  type XYPosition,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  WorkspaceElementKind,
  type MergeComparisonView,
  type WorkspaceMapView,
} from '../view-contract';
import { CanvasControls } from './canvas-controls';
import { Button } from '../../../ui/primitives/button';
import { CodeSymbolCard, type CodeSymbol } from './code-symbol-card';

/** Identifies an evidence claim to inspect inside the visible map scope. */
export interface CanvasInspection {
  readonly id: string;
  readonly claimId: string;
  readonly scopeId: string;
  readonly label: string;
}

/** Opens an inspection and stores its keyboard focus origin. */
export type InspectClaim = (selection: CanvasInspection, opener: HTMLElement) => void;

/** Supplies the current graph and selection independent of its viewport. */
export interface ArchitectureCanvasProps {
  readonly map: WorkspaceMapView;
  readonly scopeId: string;
  readonly selectedId: string | null;
  readonly inspecting: boolean;
  readonly measureTitleBottom?: (() => number | undefined) | undefined;
  readonly comparisonId?: string | undefined;
  readonly changes?: MergeComparisonView['changes'] | undefined;
  readonly onInspect: InspectClaim;
}

/** Carries interactive evidence context for a rendered graph element. */
interface InspectionData extends Record<string, unknown> {
  readonly inspection: CanvasInspection;
  readonly onInspect: InspectClaim;
  readonly active: boolean;
  readonly change?: MergeComparisonView['changes'][number]['kind'] | undefined;
  readonly label?: string;
}

/** Represents a source-level node in React Flow. */
type SourceNode = Node<InspectionData & { readonly symbol: CodeSymbol }, 'source'>;

const symbolKinds = {
  [WorkspaceElementKind.function]: 'Function',
  [WorkspaceElementKind.method]: 'Method',
  [WorkspaceElementKind.call]: 'Call',
} as const;

/** Represents an inspectable source relationship in React Flow. */
type SourceEdge = Edge<InspectionData, 'observed'>;

function SourceNodeFace({ data }: NodeProps<SourceNode>) {
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <CodeSymbolCard
        className="nodrag nopan"
        symbol={data.symbol}
        controlId={data.inspection.id}
        selected={data.active}
        change={data.change}
        onInspect={(event) => data.onInspect(data.inspection, event.currentTarget)}
      />
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}

function ObservedEdge(props: EdgeProps<SourceEdge>) {
  const [path, labelX, labelY] = getSmoothStepPath(props);
  const { data } = props;
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        {...(props.style === undefined ? {} : { style: props.style })}
        {...(props.markerEnd === undefined ? {} : { markerEnd: props.markerEnd })}
      />
      {data && (
        <EdgeLabelRenderer>
          <Button
            variant="ghost"
            size="xs"
            type="button"
            className="narys-edge-label nodrag nopan"
            data-map-control={data.inspection.id}
            aria-label={data.inspection.label}
            aria-description={data.change}
            aria-pressed={data.active}
            style={{
              transform: 'translate(-50%, -50%) translate(' + labelX + 'px, ' + labelY + 'px)',
            }}
            onClick={(event) => data.onInspect(data.inspection, event.currentTarget)}
          >
            {data.label}
            {data.change && (
              <span className="narys-change-label" data-change={data.change}>
                {data.change}
              </span>
            )}
          </Button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

function WorkspaceCanvasControls({ onFit }: { readonly onFit: () => void }) {
  const flow = useReactFlow();
  return (
    <CanvasControls
      className="narys-map-tools"
      onZoomIn={() => {
        void flow.zoomIn();
      }}
      onZoomOut={() => {
        void flow.zoomOut();
      }}
      onFit={onFit}
    />
  );
}

const nodeTypes = { source: SourceNodeFace };
const edgeTypes = { observed: ObservedEdge };

/** Assigns stable positions for observed identities inside one comparison scope. */
class CanvasLayout {
  /** Keeps an existing slot for every surviving identity and appends new ones without collisions. */
  static positions(
    previous: ReadonlyMap<string, XYPosition> | undefined,
    elements: NonNullable<WorkspaceMapView['elements']>,
    relationships: WorkspaceMapView['relationships'],
  ): ReadonlyMap<string, XYPosition> {
    if (previous && elements.every(({ id }) => previous.has(id))) return previous;
    const positions = new Map(previous);
    const targets = new Set(relationships?.map((relation) => relation.targetElementId));
    const rows = [0, 0];
    for (const position of positions.values()) {
      const column = position.x === 0 ? 0 : 1;
      rows[column] = Math.max(rows[column] ?? 0, position.y / 116 + 1);
    }
    for (const { id } of elements) {
      if (positions.has(id)) continue;
      const column = targets.has(id) ? 1 : 0;
      const row = rows[column] ?? 0;
      rows[column] = row + 1;
      positions.set(id, { x: column * 432, y: row * 116 });
    }
    return positions;
  }
}

/** Renders the supplied elements and explicit directed relationships as a read-only map. */
export function ArchitectureCanvas({
  map,
  scopeId,
  selectedId,
  inspecting,
  measureTitleBottom,
  comparisonId,
  changes,
  onInspect,
}: ArchitectureCanvasProps) {
  const frameElement = useRef<HTMLDivElement>(null);
  const flow = useRef<ReactFlowInstance<SourceNode, SourceEdge>>(null);
  const [ready, setReady] = useState(false);
  const [layouts, setLayouts] = useState<ReadonlyMap<string, ReadonlyMap<string, XYPosition>>>(
    () => new Map(),
  );
  const viewports = useRef(new Map<string, Viewport>());
  const previousViewportKey = useRef<string>(undefined);
  const layoutKey = (comparisonId ?? 'current') + '/' + scopeId;
  const viewportKey = layoutKey + (inspecting ? '/overlay' : '/full');
  const elements = useMemo(
    () => (map.elements ?? []).filter((element) => element.scopeId === scopeId),
    [map.elements, scopeId],
  );
  const previous = layouts.get(layoutKey);
  const positions = CanvasLayout.positions(previous, elements, map.relationships);
  const hasElements = elements.length > 0;
  if (hasElements && previous !== positions) {
    setLayouts(new Map(layouts).set(layoutKey, positions));
  }

  const fitCanvas = useCallback(() => {
    const instance = flow.current;
    const element = frameElement.current;
    if (!instance || !element) return;
    const bounds = instance.getNodesBounds(instance.getNodes());
    const canvasTop = element.getBoundingClientRect().top;
    const headerBottom = measureTitleBottom?.() ?? canvasTop;
    const titleInset = Math.max(0, headerBottom - canvasTop) + 24;
    const height = Math.max(120, element.clientHeight - titleInset - 56);
    const viewport = getViewportForBounds(bounds, element.clientWidth, height, 0.2, 1.15, 0.24);
    void instance.setViewport({ ...viewport, y: viewport.y + titleInset });
  }, [measureTitleBottom]);

  useEffect(() => {
    const instance = flow.current;
    if (!ready || !instance || !hasElements || previousViewportKey.current === viewportKey) return;
    const oldKey = previousViewportKey.current;
    if (oldKey !== undefined) viewports.current.set(oldKey, instance.getViewport());
    const frame = requestAnimationFrame(() => {
      const viewport = viewports.current.get(viewportKey);
      if (viewport) void instance.setViewport(viewport);
      else fitCanvas();
      previousViewportKey.current = viewportKey;
    });
    return () => cancelAnimationFrame(frame);
  }, [fitCanvas, hasElements, ready, viewportKey]);

  const { nodes, edges } = useMemo(() => {
    const byId = new Map(elements.map((element) => [element.id, element]));
    const marks = new Map(changes?.map(({ subjectId, kind }) => [subjectId, kind]));
    const nodes: SourceNode[] = elements.map((element) => {
      return {
        id: element.id,
        type: 'source',
        position: positions.get(element.id) ?? { x: 0, y: 0 },
        initialWidth: 292,
        initialHeight: 42,
        draggable: false,
        data: {
          symbol: {
            name: element.name,
            kind: element.kind === undefined ? 'Symbol' : symbolKinds[element.kind],
            members: [],
          },
          inspection: {
            id: element.id,
            claimId: element.evidenceClaimId,
            scopeId,
            label: element.name,
          },
          onInspect,
          active: selectedId === element.id,
          change: marks.get(element.id),
        },
      };
    });
    const edges: SourceEdge[] = [];
    for (const relationship of map.relationships ?? []) {
      const from = byId.get(relationship.sourceElementId);
      const to = byId.get(relationship.targetElementId);
      if (relationship.scopeId !== scopeId || from === undefined || to === undefined) continue;
      const active = selectedId === relationship.id;
      const change = marks.get(relationship.id);
      const label = relationship.kind
        ? relationship.kind[0]?.toUpperCase() + relationship.kind.slice(1).replaceAll('-', ' ')
        : 'Relationship';
      const stroke = active ? '#0f62fe' : '#525252';
      edges.push({
        id: relationship.id,
        type: 'observed',
        source: from.id,
        target: to.id,
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        style: { stroke, ...(change === 'removed' ? { strokeDasharray: '6 4' } : {}) },
        data: {
          inspection: {
            id: relationship.id,
            claimId: relationship.evidenceClaimId,
            scopeId,
            label: 'Inspect ' + label.toLowerCase() + ' from ' + from.name + ' to ' + to.name,
          },
          onInspect,
          active,
          label,
          change,
        },
      });
    }
    return { nodes, edges };
  }, [changes, elements, map.relationships, onInspect, positions, scopeId, selectedId]);

  return (
    <div ref={frameElement} className="narys-map" aria-label="Architecture map">
      <ReactFlow
        onInit={(instance) => {
          flow.current = instance;
          setReady(true);
        }}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.2}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} size={1} color="var(--grid)" />
        {nodes.length > 0 && <WorkspaceCanvasControls onFit={fitCanvas} />}
      </ReactFlow>
    </div>
  );
}
