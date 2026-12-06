import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { server, workflow } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { CodeMapBranch } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CodeMapBranch";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Code Map Branch",
  component: CodeMapBranch,
  decorators: [withCanvasTheme],
  args: {
    state: workflow.states.find(state => state.id === server.id)!, expanded: new Set<string>(),
    focused: null, onToggle: fn(), onLocate: fn(),
  },
  render: args => <nav className="expandable-code-map" data-open aria-label="Code map branch">
    <ul className="code-map-root"><CodeMapBranch {...args} /></ul>
  </nav>,
} satisfies Meta<typeof CodeMapBranch>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const expand = within(canvasElement).getByRole("button", { name: "Expand Narys web server" });
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(expand);
    await expect(args.onToggle).toHaveBeenCalledWith(server.id);
  },
};
export const Expanded: Story = { args: { expanded: new Set([server.id]) } };
export const Focused: Story = { args: { active: server.id, focused: server.id } };
export const Leaf: Story = { args: { state: workflow.states.find(state => state.id === "contract")! } };
