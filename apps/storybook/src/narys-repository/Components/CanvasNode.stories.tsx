import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { navigation, server, sqlite } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { canvasControlOverflows } from "../component-geometry";
import { GraphComponentPreview } from "@narys/ui/legacy/catalog/graph-component-preview";
import { previewNodes } from "../component-fixtures";
import type { FlowCard } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/flow-types";

function CanvasNodeExample({ data }: { readonly data: FlowCard["data"] }) {
  const childCount = data.children?.length ?? 0;
  const height = childCount ? 61 + childCount * 33 : 56;
  const width = data.state.kind === "return" ? 190 : previewNodes[0].width;
  return <GraphComponentPreview nodes={[{ ...previewNodes[0], width, height, data }]} />;
}

const base: FlowCard["data"] = {
  state: server, selected: false, located: false, focused: false, onSelect: fn(), onFocus: fn(), onMove: fn(),
  drilldown: { id: server.id, label: server.title, expanded: false, onOpen: fn() },
};
const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Node",
  component: CanvasNodeExample,
  decorators: [withCanvasTheme],
  afterEach: async ({ canvasElement }) => { await expect(canvasControlOverflows(canvasElement)).toEqual([]); },
  args: { data: base },
} satisfies Meta<typeof CanvasNodeExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Inspect Narys web server" }));
    await expect(args.data.onSelect).toHaveBeenCalled();
    const move = canvas.getByRole("button", { name: "Move Narys web server" });
    move.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(args.data.onMove).toHaveBeenCalledWith(16, 0);
    await userEvent.click(move);
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Move Narys web server" }));
    await userEvent.click(dialog.getByRole("button", { name: "Move down" }));
    await expect(args.data.onMove).toHaveBeenCalledWith(0, 16);
    await expect(dialog.getByRole("status")).toHaveTextContent("Narys web server moved");
    await userEvent.keyboard("{Escape}");
    await expect(move).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Expand Narys web server" }));
    await expect(args.data.drilldown?.onOpen).toHaveBeenCalled();
  },
};
export const Selected: Story = { args: { data: { ...base, selected: true } } };
export const Located: Story = { args: { data: { ...base, located: true } } };
export const Focused: Story = { args: { data: { ...base, focused: true } } };
export const Expanded: Story = { args: { data: { ...base, dragFromCard: true, drilldown: { ...base.drilldown!, expanded: true } } } };
export const Database: Story = { args: { data: { ...base, state: sqlite, drilldown: undefined } } };
export const WorkerResult: Story = {
  args: { data: { ...base, state: { ...navigation.pathTo("dispatch-return").at(-1)!, x: 0, y: 0 },
    drilldown: undefined, dragFromCard: true } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByText("Return the first worker result").closest(".posthog-flow-leaf-card");
    if (!card) throw new Error("Missing worker result card");
    const style = getComputedStyle(card);
    await expect(style.borderRadius).toBe("3px");
    await expect(style.backgroundColor).toBe("rgb(232, 218, 255)");
    await expect(style.borderInlineStartWidth).toBe("3px");
  },
};
export const LongName: Story = {
  args: { data: { ...base, state: { ...server, title: "Repository snapshot discovery and dependency inventory renderer" } } },
};

export const MoveControlsOpen: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Move Narys web server" }));
    await expect(within(canvasElement.ownerDocument.body).getByRole("dialog", { name: "Move Narys web server" })).toBeVisible();
  },
};


export const LongRelationship: Story = {
  args: { data: {
    ...base,
    state: { ...server, title: "Repository snapshot discovery and dependency inventory renderer" },
    drilldown: undefined,
    reference: {
      id: "dependency", control: "inline-dependency", expanded: false, condition: "Renders",
      label: "Workspace configuration and repository membership resolver", onOpen: fn(),
    },
  } },
};

export const ChildPreviews: Story = {
  args: { data: {
    ...base,
    children: [
      { id: "configuration", label: "Resolve repository configuration and signed-in workspace membership", condition: "Configuration is available", onOpen: fn() },
      { id: "source", label: "Load exact source excerpts for the pinned revision", onOpen: fn() },
    ],
  } },
};
