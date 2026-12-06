import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Tabs";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Tabs",
  component: Tabs,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { defaultValue: "summary", activation: "automatic" },
  render: args => <Tabs {...args}>
    <TabsList aria-label="Component details" className="narys-primitive-row">
      <TabsTab value="summary">Summary</TabsTab>
      <TabsTab value="source">Source</TabsTab>
      <TabsTab value="history" disabled>History</TabsTab>
    </TabsList>
    <TabsPanel value="summary">Component summary</TabsPanel>
    <TabsPanel value="source">Pinned source excerpt</TabsPanel>
    <TabsPanel value="history">Change history</TabsPanel>
  </Tabs>,
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Summary: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summary = canvas.getByRole("tab", { name: "Summary" });
    const source = canvas.getByRole("tab", { name: "Source" });
    summary.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(source).toHaveAttribute("aria-selected", "true");
    await waitFor(async () => {
      const selectedStyle = getComputedStyle(source);
      await expect(selectedStyle.backgroundColor).toBe("rgb(237, 245, 255)");
      await expect(selectedStyle.borderBottomColor).toBe("rgb(15, 98, 254)");
      await expect(getComputedStyle(summary).color).toBe("rgb(111, 111, 111)");
    });
    await expect(canvas.getByRole("tabpanel", { name: "Source" })).toHaveTextContent("Pinned source excerpt");
    await userEvent.click(summary);
    await expect(summary).toHaveAttribute("aria-selected", "true");
  },
};
export const SourceSelected: Story = { args: { defaultValue: "source" } };
