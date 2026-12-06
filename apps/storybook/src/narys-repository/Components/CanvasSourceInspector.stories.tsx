import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { provider, server, serverLinks, snapshot } from "../component-fixtures";
import { InspectorComponentPreview } from "@narys/ui/legacy/catalog/component-preview";
import { withCanvasTheme } from "../component-preview";
import { CanvasSourceInspector } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasSourceInspector";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Source Inspector",
  component: CanvasSourceInspector,
  decorators: [withCanvasTheme],
  args: { evidence: server, links: serverLinks, revision: snapshot.revision, onDismiss: fn(), onNavigate: fn() },
  render: args => <InspectorComponentPreview><CanvasSourceInspector {...args} /></InspectorComponentPreview>,
} satisfies Meta<typeof CanvasSourceInspector>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PinnedSource: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: server.title })).toBeVisible();
    await expect(canvas.getByRole("link", { name: /workspace-runtime.ts/ })).toHaveAttribute("href", server.sources[0].href);
    const close = canvas.getByRole("button", { name: "Close inspector" });
    await userEvent.click(close);
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
    close.blur();
  },
};
export const WithoutRelatedComponents: Story = { args: { evidence: provider, links: [] } };
export const IllustrativeSource: Story = { args: { revision: undefined, links: [] } };


export const WithDependencies: Story = {
  args: { dependencies: <p>Workspace SQLite provides state storage.</p> },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const dependencies = canvas.getByRole("tab", { name: "Dependencies" });
    dependencies.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Source" })).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Source" }).querySelector("pre")).toBeVisible();
    await userEvent.click(dependencies);
    await expect(canvas.getByRole("tabpanel", { name: "Dependencies" })).toHaveTextContent("Workspace SQLite");
  },
};
