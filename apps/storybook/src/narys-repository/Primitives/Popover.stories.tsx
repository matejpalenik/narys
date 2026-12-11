import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { buttonAppearance } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Button";
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Popover";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Popover",
  component: Popover,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  render: args => <Popover {...args}>
    <PopoverTrigger>View options</PopoverTrigger>
    <PopoverContent sideOffset={4}>
      <PopoverTitle>Options</PopoverTitle>
      <PopoverClose {...buttonAppearance({ variant: "ghost", size: "sm" })}>Done</PopoverClose>
    </PopoverContent>
  </Popover>,
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name: "View options" });
    const body = within(canvasElement.ownerDocument.body);
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await expect(await body.findByRole("dialog", { name: "Options" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(trigger).toHaveFocus();
    await expect(body.queryByRole("dialog", { name: "Options" })).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await userEvent.click(body.getByRole("button", { name: "Done" }));
    await expect(trigger).toHaveFocus();
  },
};
export const Open: Story = { args: { defaultOpen: true } };
