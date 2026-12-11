import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { narysRepositoryCanvas } from "../../narys-repository-fixture";
import { overview, server, sqlite, workflow } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { AlgorithmGraph } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/AlgorithmGraph";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Repository Graph",
  component: AlgorithmGraph,
  decorators: [withCanvasTheme],
  args: { diagram: overview.diagram, onSelect: fn(), onFocusNode: fn(), movableParents: new Map<string, string>() },
  render: args => <div className="stage posthog-stage expandable-workflow-stage" data-hide-heading>
    <AlgorithmGraph {...args} />
  </div>,
} satisfies Meta<typeof AlgorithmGraph>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const graph = within(canvasElement).getByRole("region", { name: "Algorithm control flow" });
    const nodes = graph.querySelectorAll<HTMLElement>(".react-flow__node");
    await expect(nodes).toHaveLength(overview.diagram.states.length);
    for (const node of nodes) {
      const endpoints = [...node.querySelectorAll<HTMLElement>(".react-flow__handle")];
      await expect(endpoints.filter((endpoint) => endpoint.classList.contains("source"))
        .map((endpoint) => endpoint.dataset.handleid).sort()).toEqual(
        ["bottom", "cross-left", "cross-right", "left", "right", "top-out"],
      );
      await expect(endpoints.filter((endpoint) => endpoint.classList.contains("target"))
        .map((endpoint) => endpoint.dataset.handleid).sort()).toEqual(
        ["bottom-in", "cross-left-in", "cross-right-in", "left-in", "right-in", "top"],
      );
      for (const endpoint of endpoints) {
        await expect(endpoint.tabIndex).toBe(-1);
        await expect(getComputedStyle(endpoint).pointerEvents).toBe("none");
      }
    }
  },
};
export const SelectedComponent: Story = { args: { selected: sqlite.id } };
export const FocusedNeighborhood: Story = { args: { focused: server.id, located: server.id } };

const expanded = narysRepositoryCanvas.canvasLayout(workflow, new Set([server.id]), overview.diagram.title);
export const ExpandedWorkflow: Story = { args: { diagram: expanded.diagram, regions: expanded.regions } };
