import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { overview, server } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { AlgorithmGraph } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/AlgorithmGraph";

const inspect = fn();
const meta = {
  title: "Narys/Components/Focused Component Actions",
  component: AlgorithmGraph,
  tags: ["narys-catalog"],
  decorators: [withCanvasTheme],
  render: args => <div className="stage posthog-stage expandable-workflow-stage" data-hide-heading>
    <AlgorithmGraph {...args} />
  </div>,
  args: { diagram: overview.diagram, focused: server.id, onSelect: inspect, movableParents: new Map() },
} satisfies Meta<typeof AlgorithmGraph>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Available: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const actions = within(within(canvasElement).getByRole("group", { name: "Actions for Narys web server" }));
    const inspectButton = actions.getByRole("button", { name: "Inspect focused component: Narys web server" });
    inspectButton.focus();
    await userEvent.keyboard("{Enter}");
    await expect(inspect).toHaveBeenCalledWith(server);
  },
};
