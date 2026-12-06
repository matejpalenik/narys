import type { Meta, StoryObj } from "@storybook/react-vite";
import { expandedRegionPadding } from "@narys/ui/legacy/workspace/repository-canvas/expandable-flow";
import { withCanvasTheme } from "../component-preview";
import { GraphComponentPreview } from "@narys/ui/legacy/catalog/graph-component-preview";
import { previewNodes } from "../component-fixtures";
import type { TransactionBox } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/flow-types";

function CanvasRegionExample({ data }: { readonly data: TransactionBox["data"] }) {
  const { top, inline, bottom } = expandedRegionPadding;
  return <GraphComponentPreview nodes={[
    { id: "region", type: "transaction", position: { x: -inline, y: -top }, width: 300 + 2 * inline, height: 56 + top + bottom,
      selectable: false, zIndex: -1, data },
    previewNodes[0],
  ]} />;
}

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Region",
  component: CanvasRegionExample,
  decorators: [withCanvasTheme],
} satisfies Meta<typeof CanvasRegionExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RuntimeBoundary: Story = { args: { data: { kind: "runtime", label: "Runtime" } } };
export const FocusedBoundary: Story = { args: { data: { kind: "subflow", label: "GitHub", emphasis: "active" } } };
export const ExpandedWorkflow: Story = { args: { data: { kind: "subflow", label: "Workflow" } } };
export const Transaction: Story = { args: { data: { kind: "transaction", label: "One database transaction" } } };
export const Loop: Story = { args: { data: { kind: "loop", label: "Repeat for pending work" } } };
