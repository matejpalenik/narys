import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { Plus } from "lucide-react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Button } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Button";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Button",
  component: Button,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { children: "Run check", onClick: fn() },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole("button", { name: "Run check" });
    button.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    await userEvent.click(button);
    const result = await createAgent().act({ steps: [{ ref: "Run check", action: "press" }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(args.onClick).toHaveBeenCalledTimes(4);
  },
};

export const Disabled: Story = {
  args: { disabled: true, onClick: fn() },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole("button", { name: "Run check" });
    await expect(button).toBeDisabled();
    button.click();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

export const IconOnly: Story = {
  args: { onClick: fn(), variant: "ghost", size: "icon-sm", "aria-label": "Add component", children: <Plus aria-hidden="true" /> },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole("button", { name: "Add component" });
    const target = button.getBoundingClientRect();
    await expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(24);
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

const variants = [
  ["default", "Primary"], ["secondary", "Secondary"], ["outline", "Outline"], ["ghost", "Ghost"],
  ["destructive", "Destructive"], ["link", "Link-style action"],
] as const;

function ButtonVariantsExample() {
  const [pressed, setPressed] = useState("");
  return <div>
    <div className="narys-primitive-row">
      {variants.map(([variant, label]) => <Button key={variant} variant={variant} onClick={() => setPressed(label)}>{label}</Button>)}
    </div>
    <p role="status">{pressed}</p>
  </div>;
}

export const Variants: Story = {
  render: () => <ButtonVariantsExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const primary = canvas.getByRole("button", { name: "Primary" });
    const style = getComputedStyle(primary);
    await expect(style).toMatchObject({
      backgroundColor: "rgb(15, 98, 254)",
      borderTopLeftRadius: "0px",
      fontWeight: "400",
      paddingInlineEnd: "64px",
    });
    await expect(primary.getBoundingClientRect().height).toBe(40);
    for (const [, label] of variants) {
      await userEvent.click(canvas.getByRole("button", { name: label }));
      await expect(canvas.getByRole("status")).toHaveTextContent(label);
    }
  },
};
