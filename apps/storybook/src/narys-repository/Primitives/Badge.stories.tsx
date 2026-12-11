import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Badge } from "@narys/ui/legacy/catalog/Badge";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Badge",
  component: Badge,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

const statuses = [
  ["green", "Verified"],
  ["amber", "Pending review"],
  ["blue", "In progress"],
  ["purple", "Pinned revision"],
  ["teal", "Linked"],
  ["magenta", "Experimental"],
  ["red", "Source unavailable"],
  ["neutral", "Archived"],
] as const;

export const Statuses: Story = {
  render: () => <div className="narys-primitive-row">
    {statuses.map(([tone, label]) => <Badge key={tone} tone={tone}>{label}</Badge>)}
  </div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fills = statuses.map(([, label]) => getComputedStyle(canvas.getByText(label)).backgroundColor);
    await expect(new Set(fills).size).toBe(statuses.length);
  },
};
