import { MarkerType } from "@xyflow/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { withCanvasTheme } from "../component-preview";
import { GraphComponentPreview } from "@narys/ui/legacy/catalog/graph-component-preview";
import { previewNodes } from "../component-fixtures";
import type { BendEdge } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/flow-types";

function BendEdgeExample({ edge }: { readonly edge: BendEdge }) {
  return <GraphComponentPreview nodes={previewNodes} edges={[edge]} />;
}

const edge: BendEdge = {
  id: "bend", type: "bend", source: previewNodes[0].id, sourceHandle: "right",
  target: previewNodes[1].id, targetHandle: "left-in", label: "Calls / Reads",
  data: { lane: 340, loop: false, crossing: true },
  markerEnd: { type: MarkerType.ArrowClosed, color: "var(--scheme-action)" },
  style: { stroke: "var(--scheme-action)", strokeWidth: 1.5, strokeDasharray: "6 4" },
};
const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Relationship Edge",
  component: BendEdgeExample,
  decorators: [withCanvasTheme],
  args: { edge },
} satisfies Meta<typeof BendEdgeExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LabeledRelationship: Story = {};
export const LabelDimmed: Story = { args: { edge: { ...edge, data: { ...edge.data!, dimmed: true } } } };
