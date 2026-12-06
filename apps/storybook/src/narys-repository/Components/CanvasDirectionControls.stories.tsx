import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Popover, PopoverTrigger } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Popover";
import { withPrimitivePreview } from "../Primitives/primitive-preview";
import { CanvasDirectionControls } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasDirectionControls";

const meta = {
  title: "Narys/Components/Direction Controls",
  component: CanvasDirectionControls,
  tags: ["narys-catalog"],
  decorators: [withPrimitivePreview],
  render: args => <Popover>
    <PopoverTrigger>{args.title}</PopoverTrigger>
    <CanvasDirectionControls {...args} />
  </Popover>,
  args: { title: "Move component", mode: "move", announcement: "Component moved", onStep: fn() },
} satisfies Meta<typeof CanvasDirectionControls>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Move: Story = {
  play: async ({ args, canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const trigger = within(canvasElement).getByRole("button", { name: "Move component" });
    await userEvent.click(trigger);
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Move component" }));
    for (const [label, x, y] of [["Move up", 0, -1], ["Move left", -1, 0], ["Move down", 0, 1], ["Move right", 1, 0]] as const) {
      const button = dialog.getByRole("button", { name: label });
      button.focus();
      await userEvent.keyboard("{Enter}");
      await expect(args.onStep).toHaveBeenLastCalledWith(x, y);
    }
    await expect(dialog.getByRole("status")).toHaveTextContent("Component moved");
    await userEvent.keyboard("{Escape}");
    await expect(trigger).toHaveFocus();
  },
};
export const Pan: Story = { args: { title: "Pan graph", mode: "pan", announcement: undefined } };
