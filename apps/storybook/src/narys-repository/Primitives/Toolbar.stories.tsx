import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Toolbar, ToolbarButton } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Toolbar";
import { withPrimitivePreview } from "./primitive-preview";

const fit = fn();
const refresh = fn();
const meta = {
  title: "Narys/Legacy Primitives/Toolbar",
  component: Toolbar,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  render: args => <Toolbar {...args} aria-label="Map controls" className="narys-primitive-row">
    <ToolbarButton size="sm" onClick={fit}>Fit view</ToolbarButton>
    <ToolbarButton size="sm" disabled>Undo</ToolbarButton>
    <ToolbarButton size="sm" onClick={refresh}>Refresh</ToolbarButton>
  </Toolbar>,
} satisfies Meta<typeof Toolbar>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Actions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fitButton = canvas.getByRole("button", { name: "Fit view" });
    await userEvent.click(fitButton);
    await expect(fit).toHaveBeenCalled();
    fitButton.focus();
    await userEvent.keyboard("{ArrowRight}");
    const undo = canvas.getByRole("button", { name: "Undo" });
    if (canvasElement.ownerDocument.activeElement === undo) await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("button", { name: "Refresh" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(refresh).toHaveBeenCalled();
  },
};
