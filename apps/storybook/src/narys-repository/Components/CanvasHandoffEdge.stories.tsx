import { MarkerType } from "@xyflow/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withCanvasTheme } from "../component-preview";
import { GraphComponentPreview } from "@narys/ui/legacy/catalog/graph-component-preview";
import { previewNodes } from "../component-fixtures";
import type { HandoffEdge } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/flow-types";

function HandoffEdgeExample({ edge }: { readonly edge: HandoffEdge }) {
  return <GraphComponentPreview nodes={previewNodes} edges={[edge]} />;
}

const edge: HandoffEdge = {
  id: "handoff", type: "handoff", source: previewNodes[0].id, sourceHandle: "right",
  target: previewNodes[1].id, targetHandle: "left-in", label: "Reads",
  data: { id: "server-read", action: "Follow read to Workspace SQLite", onFollow: fn(), relationship: true, lane: 336 },
  markerEnd: { type: MarkerType.ArrowClosed, color: "var(--scheme-action)" },
  style: { stroke: "var(--scheme-action)", strokeWidth: 1.5, strokeDasharray: "6 4" },
};
const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Handoff Edge",
  component: HandoffEdgeExample,
  decorators: [withCanvasTheme],
  args: { edge },
} satisfies Meta<typeof HandoffEdgeExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FollowRelationship: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "Reads Follow read to Workspace SQLite" }));
    await expect(args.edge.data?.onFollow).toHaveBeenCalledWith("server-read");
  },
};
export const Dimmed: Story = { args: { edge: { ...edge, data: { ...edge.data!, dimmed: true } } } };
