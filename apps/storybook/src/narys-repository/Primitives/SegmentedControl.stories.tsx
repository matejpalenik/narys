import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { SegmentedControl, SegmentedControlItem } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/SegmentedControl";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Segmented Control",
  component: SegmentedControl,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { defaultValue: "components" },
  render: args => <SegmentedControl {...args} aria-label="Repository view" className="narys-primitive-row">
    <SegmentedControlItem value="components">Components</SegmentedControlItem>
    <SegmentedControlItem value="files">Files</SegmentedControlItem>
    <SegmentedControlItem value="changes" disabled>Changes</SegmentedControlItem>
  </SegmentedControl>,
} satisfies Meta<typeof SegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Views: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const components = canvas.getByRole("radio", { name: "Components" });
    const files = canvas.getByRole("radio", { name: "Files" });
    components.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(files).toBeChecked();
    await waitFor(async () => {
      const selectedStyle = getComputedStyle(files);
      await expect(selectedStyle.backgroundColor).toBe("rgb(237, 245, 255)");
      await expect(selectedStyle.borderBottomColor).toBe("rgb(15, 98, 254)");
      await expect(getComputedStyle(components).color).toBe("rgb(111, 111, 111)");
    });
    await expect(canvas.getByRole("radio", { name: "Changes" })).not.toBeChecked();
    await userEvent.click(components);
    await expect(components).toBeChecked();
  },
};
export const FilesSelected: Story = { args: { defaultValue: "files" } };
