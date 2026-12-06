import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Toggle } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Toggle";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Toggle",
  component: Toggle,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { children: "Keep in view", variant: "outline" },
} satisfies Meta<typeof Toggle>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Off: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Keep in view" });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    button.focus();
    await userEvent.keyboard(" ");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(button);
    await expect(button).toHaveAttribute("aria-pressed", "false");
  },
};
export const On: Story = { args: { defaultPressed: true } };
export const Disabled: Story = { args: { disabled: true } };
