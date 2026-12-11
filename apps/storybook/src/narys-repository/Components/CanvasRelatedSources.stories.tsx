import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EvidencePanel } from "@narys/ui/legacy/workspace/evidence-panel";
import { server, serverLinks } from "../component-fixtures";
import { InspectorComponentPreview } from "@narys/ui/legacy/catalog/component-preview";
import { withCanvasTheme } from "../component-preview";
import { CanvasRelatedSources } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasRelatedSources";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Related Components",
  component: CanvasRelatedSources,
  decorators: [withCanvasTheme],
  args: { links: serverLinks, onNavigate: fn() },
  render: args => <InspectorComponentPreview><EvidencePanel title={server.title}>
    <CanvasRelatedSources {...args} />
  </EvidencePanel></InspectorComponentPreview>,
} satisfies Meta<typeof CanvasRelatedSources>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Related: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const link = args.links.at(-1)!;
    await userEvent.click(within(canvasElement).getByRole("button", { name: link.label }));
    await expect(args.onNavigate).toHaveBeenCalledWith(link.target);
  },
};
export const NoRelatedComponents: Story = {
  args: { links: [] },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    await expect(within(canvasElement).queryByRole("heading", { name: "On this canvas" })).not.toBeInTheDocument();
  },
};
