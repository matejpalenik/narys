'use client';

import '@xyflow/react/style.css';
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  getSmoothStepPath,
  getViewportForBounds,
  type Edge,
  type EdgeProps,
  type ReactFlowInstance,
  type Viewport,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useEffect, useMemo, useRef } from 'react';
import type { WorkspaceMapView } from '../view-contract';
import { ArchitectureNodeFace } from './architecture-node-face';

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
  readonly onInspect: InspectClaim;
}

/** Carries interactive evidence context for a rendered graph element. */
interface InspectionData extends Record<string, unknown> {
  readonly inspection: CanvasInspection;
  readonly onInspect: InspectClaim;
  readonly active: boolean;
}

/** Represents a source-level node in React Flow. */
type SourceNode = Node<InspectionData, 'source'>;

/** Represents an inspectable source relationship in React Flow. */
type SourceEdge = Edge<InspectionData, 'observed'>;

function SourceNodeFace({ data }: NodeProps<SourceNode>) {
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button
        type="button"
        className="narys-map-node nodrag nopan"
        aria-label={'Inspect ' + data.inspection.label}
        aria-pressed={data.active}
        onClick={(event) => data.onInspect(data.inspection, event.currentTarget)}
      >
        <ArchitectureNodeFace name={data.inspection.label} />
      </button>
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
          <button
            type="button"
            className="narys-edge-label nodrag nopan"
            aria-label={data.inspection.label}
            aria-pressed={data.active}
            style={{
              transform: 'translate(-50%, -50%) translate(' + labelX + 'px, ' + labelY + 'px)',
            }}
            onClick={(event) => data.onInspect(data.inspection, event.currentTarget)}
          >
            Calls
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { source: SourceNodeFace };
const edgeTypes = { observed: ObservedEdge };

/** Renders the supplied elements and explicit directed relationships as a read-only map. */
export function ArchitectureCanvas({
  map,
  scopeId,
  selectedId,
  inspecting,
  onInspect,
}: ArchitectureCanvasProps) {
  const frameElement = useRef<HTMLDivElement>(null);
  const flow = useRef<ReactFlowInstance<SourceNode, SourceEdge>>(null);
  const originalViewport = useRef<Viewport>(null);
  useEffect(() => {
    const instance = flow.current;
    const element = frameElement.current;
    if (!instance || !element || !globalThis.matchMedia('(min-width: 64rem)').matches) return;
    if (inspecting) originalViewport.current ??= instance.getViewport();
    const frame = requestAnimationFrame(() => {
      if (inspecting) {
        const bounds = instance.getNodesBounds(instance.getNodes());
        const viewport = getViewportForBounds(
          bounds,
          element.clientWidth,
          element.clientHeight,
          0.2,
          1.15,
          0.24,
        );
        void instance.setViewport(viewport);
      } else if (originalViewport.current) {
        void instance.setViewport(originalViewport.current);
        originalViewport.current = null;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [inspecting]);
  const { nodes, edges } = useMemo(() => {
    const elements = (map.elements ?? []).filter((element) => element.scopeId === scopeId);
    const byId = new Map(elements.map((element) => [element.id, element]));
    const targets = new Set(
      (map.relationships ?? [])
        .filter((relationship) => relationship.scopeId === scopeId)
        .map((relationship) => relationship.targetElementId),
    );
    let startCount = 0;
    let endCount = 0;
    const nodes: SourceNode[] = elements.map((element) => {
      const destination = targets.has(element.id);
      const row = destination ? endCount++ : startCount++;
      return {
        id: element.id,
        type: 'source',
        position: { x: destination ? 380 : 0, y: row * 116 },
        initialWidth: 232,
        initialHeight: 64,
        draggable: false,
        data: {
          inspection: {
            id: element.id,
            claimId: element.evidenceClaimId,
            scopeId,
            label: element.name,
          },
          onInspect,
          active: selectedId === element.id,
        },
      };
    });
    const edges: SourceEdge[] = [];
    for (const relationship of map.relationships ?? []) {
      const from = byId.get(relationship.sourceElementId);
      const to = byId.get(relationship.targetElementId);
      if (relationship.scopeId !== scopeId || from === undefined || to === undefined) continue;
      const active = selectedId === relationship.id;
      edges.push({
        id: relationship.id,
        type: 'observed',
        source: from.id,
        target: to.id,
        markerEnd: { type: MarkerType.ArrowClosed, color: active ? '#0f62fe' : '#525252' },
        style: { stroke: active ? '#0f62fe' : '#525252' },
        data: {
          inspection: {
            id: relationship.id,
            claimId: relationship.evidenceClaimId,
            scopeId,
            label: 'Inspect call from ' + from.name + ' to ' + to.name,
          },
          onInspect,
          active,
        },
      });
    }
    return { nodes, edges };
  }, [map.elements, map.relationships, onInspect, scopeId, selectedId]);

  return (
    <div ref={frameElement} className="narys-map" aria-label="Architecture map">
      <ReactFlow
        onInit={(instance) => {
          flow.current = instance;
        }}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.24, maxZoom: 1.15 }}
        minZoom={0.2}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={21} size={1} color="#c6c6c6" />
        {nodes.length > 0 && <Controls position="bottom-left" showInteractive={false} />}
      </ReactFlow>
    </div>
  );
}
