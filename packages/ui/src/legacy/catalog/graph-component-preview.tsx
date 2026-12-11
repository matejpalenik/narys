import { ReactFlow, type Viewport } from '@xyflow/react';
import type { ReactNode } from 'react';
import { CanvasBendEdge } from '../workspace/repository-canvas/narys-repository/Components/CanvasBendEdge';
import { CanvasHandoffEdge } from '../workspace/repository-canvas/narys-repository/Components/CanvasHandoffEdge';
import { CanvasNode } from '../workspace/repository-canvas/narys-repository/Components/CanvasNode';
import { CanvasRegion } from '../workspace/repository-canvas/narys-repository/Components/CanvasRegion';
import type {
  FlowEdge,
  FlowNode,
} from '../workspace/repository-canvas/narys-repository/Components/flow-types';

const nodeTypes = { state: CanvasNode, transaction: CanvasRegion };
const edgeTypes = { bend: CanvasBendEdge, handoff: CanvasHandoffEdge };

export function GraphComponentPreview({
  nodes,
  edges,
  children,
  defaultViewport,
}: {
  readonly nodes: FlowNode[];
  readonly edges?: FlowEdge[];
  readonly children?: ReactNode;
  readonly defaultViewport?: Viewport;
}) {
  return (
    <div className="expandable-workflow-stage">
      <div className="posthog-flow" style={{ height: 320, maxWidth: 840 }}>
        <ReactFlow
          nodes={nodes}
          {...(edges === undefined ? {} : { edges })}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView={!defaultViewport}
          fitViewOptions={{ maxZoom: 1.15, padding: '32px' }}
          {...(defaultViewport === undefined ? {} : { defaultViewport })}
          minZoom={0.25}
          maxZoom={1.35}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          proOptions={{ hideAttribution: true }}
        >
          {children}
        </ReactFlow>
      </div>
    </div>
  );
}
