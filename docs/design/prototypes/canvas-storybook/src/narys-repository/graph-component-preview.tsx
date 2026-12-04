import { ReactFlow, type Viewport } from "@xyflow/react";
import type { ReactNode } from "react";
import { CanvasBendEdge } from "./Components/CanvasBendEdge";
import { CanvasHandoffEdge } from "./Components/CanvasHandoffEdge";
import { CanvasNode } from "./Components/CanvasNode";
import { CanvasRegion } from "./Components/CanvasRegion";
import type { FlowCard, FlowEdge, FlowNode } from "./Components/flow-types";
import { server, sqlite } from "./component-fixtures";

const nodeTypes = { state: CanvasNode, transaction: CanvasRegion };
const edgeTypes = { bend: CanvasBendEdge, handoff: CanvasHandoffEdge };

export const previewNodes: FlowCard[] = [
  { id: server.id, type: "state", width: 300, height: 56, position: { x: 0, y: 0 }, style: { pointerEvents: "auto" },
    data: { state: server, selected: false, located: false, focused: false, onSelect: () => {} } },
  { id: sqlite.id, type: "state", width: 300, height: 56, position: { x: 380, y: 115 }, style: { pointerEvents: "auto" },
    data: { state: sqlite, selected: false, located: false, focused: false, onSelect: () => {} } },
];

export function GraphComponentPreview({ nodes, edges, children, defaultViewport }: {
  readonly nodes: FlowNode[];
  readonly edges?: FlowEdge[];
  readonly children?: ReactNode;
  readonly defaultViewport?: Viewport;
}) {
  return <div className="expandable-workflow-stage">
    <div className="posthog-flow" style={{ height: 320, maxWidth: 840 }}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        fitView={!defaultViewport} fitViewOptions={{ maxZoom: 1.15, padding: "32px" }} defaultViewport={defaultViewport}
        minZoom={0.25} maxZoom={1.35} nodesConnectable={false} nodesDraggable={false} nodesFocusable={false}
        edgesFocusable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}>
        {children}
      </ReactFlow>
    </div>
  </div>;
}
