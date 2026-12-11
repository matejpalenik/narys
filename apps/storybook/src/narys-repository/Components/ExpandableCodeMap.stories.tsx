import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { navigation, repository, server, workflow } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { ExpandableCodeMap } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/ExpandableCodeMap";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Code Map",
  component: ExpandableCodeMap,
  decorators: [withCanvasTheme],
  args: {
    states: workflow.states, expanded: new Set<string>(), repository, sourceNavigation: navigation,
    focused: null, onToggle: fn(), onLocate: fn(), onOverview: fn(), onOpenSource: fn(),
  },
} satisfies Meta<typeof ExpandableCodeMap>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ComponentTree: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Focus Narys web server on canvas" }));
    await expect(args.onLocate).toHaveBeenCalledWith(server.id);
    const components = canvas.getByRole("radio", { name: "Components" });
    components.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("radio", { name: "Files" })).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("searchbox", { name: "Search tracked files" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Return to overview" }));
    await expect(args.onOverview).toHaveBeenCalled();
    await expect(canvas.getByRole("searchbox", { name: "Find a node on this canvas" })).toBeVisible();
  },
};

export const ExpandedAndFocused: Story = { args: { expanded: new Set([server.id]), active: server.id, focused: server.id } };
export const Collapsed: Story = { args: { defaultOpen: false } };
export const FilesOnly: Story = { args: { inventoryOnly: true } };
