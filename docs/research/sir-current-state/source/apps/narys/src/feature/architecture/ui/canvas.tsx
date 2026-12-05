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
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  WorkspaceElementKind,
  WorkspaceObservationStatus,
  type MergeComparisonView,
  type WorkspaceMapView,
} from '../view-contract';
import { CanvasControls } from './canvas-controls';
import type { CanvasInspection, InspectClaim } from './canvas-inspection';
import { Button } from '../../../ui/primitives/button';
import { CodeSymbolCard, type CodeSymbol } from './code-symbol-card';
import { MapObservationMark, type WorkspaceMapObservation } from './map-observation-mark';

/** Reframes the canvas around existing nodes on explicit exploration. */
export interface CanvasFraming {
  fitTargets(ids: readonly string[]): void;
}

/** Supplies the current graph and selection independent of its viewport. */
export interface ArchitectureCanvasProps {
  readonly map: WorkspaceMapView;
  readonly scopeId: string;
  readonly selectedId: string | null;
  readonly inspecting: boolean;
  readonly measureTitleBottom?: (() => number | undefined) | undefined;
  readonly comparisonId?: string | undefined;
  readonly changes?: MergeComparisonView['changes'] | undefined;
  readonly primaryNodes?: readonly string[] | undefined;
  readonly ref?: Ref<CanvasFraming>;
  readonly onInspect: InspectClaim;
}

/** Carries interactive evidence context for a rendered graph element. */
interface InspectionData extends Record<string, unknown> {
  readonly inspection: CanvasInspection;
  readonly onInspect: InspectClaim;
  readonly active: boolean;
  readonly change?: MergeComparisonView['changes'][number]['kind'] | undefined;
  readonly label?: string;
  readonly dimmed?: boolean;
  readonly routeOffset?: number;
}

/** Represents a source-level node in React Flow. */
type SourceNode = Node<
  InspectionData & {
    readonly symbol: CodeSymbol;
    readonly selectedId: string | null;
    readonly uncertainty: readonly WorkspaceMapObservation[];
  },
  'source'
>;

const symbolKinds = {
  [WorkspaceElementKind.function]: 'Function',
  [WorkspaceElementKind.method]: 'Method',
  [WorkspaceElementKind.call]: 'Call',
} as const;

/** Represents an inspectable source relationship in React Flow. */
export type SourceEdge = Edge<InspectionData, 'observed'>;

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
      {data.uncertainty.length > 0 && (
        <div className="narys-node-uncertainty">
          {data.uncertainty.map((observation) => (
            <MapObservationMark
              key={observation.id}
              observation={observation}
              scopeId={data.inspection.scopeId}
              subjectLabel={data.symbol.name}
              selectedId={data.selectedId}
              onInspect={data.onInspect}
            />
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}

export function ObservedEdge(props: EdgeProps<SourceEdge>) {
  const { data } = props;
  const [path, labelX, labelY] = getSmoothStepPath({
    ...props,
    ...(data?.routeOffset !== undefined && { offset: 20 + data.routeOffset }),
  });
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
            data-dimmed={data.dimmed}
            aria-label={data.inspection.label}
            aria-description={data.change}
            aria-pressed={data.active}
            style={{
              transform:
                'translate(-50%, -50%) translate(' +
                labelX +
                'px, ' +
                (labelY + (data.routeOffset ?? 0)) +
                'px)',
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

export function WorkspaceCanvasControls({ onFit }: { readonly onFit: () => void }) {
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
    primaryNodes: readonly string[],
  ): ReadonlyMap<string, XYPosition> {
    if (previous && elements.every(({ id }) => previous.has(id))) return previous;
    const positions = new Map(previous);
    const targets = new Set(relationships?.map((relation) => relation.targetElementId));
    const reservedRows = primaryNodes.length > 0 ? 4 : 0;
    const available = new Set(elements.map(({ id }) => id));
    const occupied = new Set([...positions.values()].map(({ x, y }) => x + '/' + y));
    const nextRow = new Map<number, number>();
    const assign = (id: string, primary: boolean): void => {
      if (positions.has(id)) return;
      const x = targets.has(id) ? 432 : 0;
      let row = primary ? 0 : (nextRow.get(x) ?? reservedRows);
      while (occupied.has(x + '/' + row * 116)) row++;
      positions.set(id, { x, y: row * 116 });
      occupied.add(x + '/' + row * 116);
      if (!primary) nextRow.set(x, row + 1);
    };
    for (const id of primaryNodes) {
      if (available.has(id)) assign(id, true);
    }
    for (const { id } of elements) assign(id, false);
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
  primaryNodes = [],
  ref,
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
  const elements = useMemo(() => {
    const endpoints = new Set(
      (map.relationships ?? [])
        .filter((relationship) => relationship.scopeId === scopeId)
        .flatMap(({ sourceElementId, targetElementId }) => [sourceElementId, targetElementId]),
    );
    return (map.elements ?? []).filter(
      (element) => element.scopeId === scopeId || endpoints.has(element.id),
    );
  }, [map.elements, map.relationships, scopeId]);
  const previous = layouts.get(layoutKey);
  const positions = CanvasLayout.positions(previous, elements, map.relationships, primaryNodes);
  const hasElements = elements.length > 0;
  if (hasElements && previous !== positions) {
    setLayouts(new Map(layouts).set(layoutKey, positions));
  }

  const fitCanvas = useCallback(
    (targetIds: readonly string[] = []) => {
      const instance = flow.current;
      const element = frameElement.current;
      if (!instance || !element) return;
      const nodes = instance.getNodes();
      const targets = targetIds.length > 0 ? nodes.filter(({ id }) => targetIds.includes(id)) : [];
      const bounds = instance.getNodesBounds(targets.length > 0 ? targets : nodes);
      const canvasTop = element.getBoundingClientRect().top;
      const headerBottom = measureTitleBottom?.() ?? canvasTop;
      const titleInset = Math.max(0, headerBottom - canvasTop) + 24;
      const height = Math.max(120, element.clientHeight - titleInset - 56);
      const viewport = getViewportForBounds(bounds, element.clientWidth, height, 0.04, 1.15, 0.24);
      void instance.setViewport({ ...viewport, y: viewport.y + titleInset });
    },
    [measureTitleBottom],
  );
  useImperativeHandle(ref, () => ({ fitTargets: fitCanvas }), [fitCanvas]);

  useEffect(() => {
    const instance = flow.current;
    if (!ready || !instance || !hasElements || previousViewportKey.current === viewportKey) return;
    const oldKey = previousViewportKey.current;
    if (oldKey !== undefined) viewports.current.set(oldKey, instance.getViewport());
    const frame = requestAnimationFrame(() => {
      const viewport = viewports.current.get(viewportKey);
      if (viewport) void instance.setViewport(viewport);
      else fitCanvas(primaryNodes);
      previousViewportKey.current = viewportKey;
    });
    return () => cancelAnimationFrame(frame);
  }, [fitCanvas, hasElements, primaryNodes, ready, viewportKey]);

  const { nodes, edges } = useMemo(() => {
    const byId = new Map(elements.map((element) => [element.id, element]));
    const uncertaintyBySubject = new Map<string, WorkspaceMapObservation[]>();
    for (const observation of map.observations ?? []) {
      if (
        observation.subjectId === undefined ||
        observation.status === WorkspaceObservationStatus.supported ||
        (observation.scopeId ?? scopeId) !== scopeId ||
        !byId.has(observation.subjectId)
      )
        continue;
      const attached = uncertaintyBySubject.get(observation.subjectId) ?? [];
      attached.push(observation);
      uncertaintyBySubject.set(observation.subjectId, attached);
    }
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
            scopeId: element.scopeId,
            label: element.name,
          },
          onInspect,
          active: selectedId === element.id,
          selectedId,
          uncertainty: uncertaintyBySubject.get(element.id) ?? [],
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
  }, [
    changes,
    elements,
    map.observations,
    map.relationships,
    onInspect,
    positions,
    scopeId,
    selectedId,
  ]);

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
        minZoom={0.04}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} size={1} color="var(--grid)" />
        {nodes.length > 0 && <WorkspaceCanvasControls onFit={() => fitCanvas()} />}
      </ReactFlow>
    </div>
  );
}
