import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withCanvasTheme } from "../component-preview";
import { CanvasNavigationActions } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasNavigationActions";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Navigation Actions",
  component: CanvasNavigationActions,
  decorators: [withCanvasTheme],
  render: args => <div className="posthog-flow-actions"><CanvasNavigationActions {...args} /></div>,
} satisfies Meta<typeof CanvasNavigationActions>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FocusedComponent: Story = {
  args: { onClear: fn() },
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Clear focus" }));
    await expect(args.onClear).toHaveBeenCalled();
  },
};
export const ReturnFromRelatedComponent: Story = {
  args: { back: { label: "Narys web server", onClick: fn() } },
};
