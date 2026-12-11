import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Link } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Link";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Link",
  component: Link,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { href: "https://github.com/matejpalenik/narys", children: "Open repository" },
} satisfies Meta<typeof Link>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Inline: Story = {
  render: args => <p>Source <Link {...args} /></p>,
  play: async ({ canvasElement, args }) => {
    const link = within(canvasElement).getByRole("link", { name: "Open repository" });
    await expect(link).toHaveAttribute("href", args.href);
    await expect(link).not.toHaveAttribute("role", "button");
  },
};
export const Outline: Story = {
  args: { variant: "outline", target: "_blank", rel: "noreferrer" },
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole("link", { name: "Open repository" });
    await expect(getComputedStyle(link).textDecorationLine).toBe("none");
  },
};
