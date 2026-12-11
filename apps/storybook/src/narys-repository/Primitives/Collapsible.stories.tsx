import { ChevronDown } from "lucide-react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Collapsible";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Collapsible",
  component: Collapsible,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  render: args => <Collapsible {...args} className="narys-primitive-disclosure">
    <CollapsibleTrigger variant="outline">Source details<ChevronDown aria-hidden="true" /></CollapsibleTrigger>
    <CollapsiblePanel><p>Verified against the pinned revision.</p></CollapsiblePanel>
  </Collapsible>,
} satisfies Meta<typeof Collapsible>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: "Source details" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Verified against the pinned revision.")).toBeVisible();
    await userEvent.keyboard(" ");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};
export const Open: Story = { args: { defaultOpen: true } };
export const Disabled: Story = { args: { disabled: true } };
