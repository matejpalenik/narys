import { createAgent } from "@ui-sdk/react/agent";
import { useReactFlow } from "@xyflow/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { withCanvasTheme } from "../component-preview";
import { GraphComponentPreview } from "@narys/ui/legacy/catalog/graph-component-preview";
import { previewNodes } from "../component-fixtures";
import { CanvasToolbar } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasToolbar";

function FittingToolbar() {
  const { fitView } = useReactFlow();
  return <CanvasToolbar onFit={() => void fitView({ maxZoom: 1.15, padding: "32px" })} />;
}

function CanvasToolbarExample({ zoom = .91 }: { readonly zoom?: number }) {
  return <GraphComponentPreview nodes={previewNodes} defaultViewport={{ x: 40, y: 40, zoom }}><FittingToolbar /></GraphComponentPreview>;
}

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Toolbar",
  component: CanvasToolbarExample,
  decorators: [withCanvasTheme],
} satisfies Meta<typeof CanvasToolbarExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ZoomAndFit: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const viewport = canvasElement.querySelector<HTMLElement>(".react-flow__viewport");
    const fit = canvas.getByRole("button", { name: "Fit control flow" });
    await waitFor(() => expect(viewport?.style.transform).toContain("scale(0.91)"));
    await userEvent.click(fit);
    await waitFor(() => expect(viewport?.style.transform).not.toContain("scale(0.91)"));
    const before = viewport?.style.transform;
    const zoomIn = canvas.getByRole("button", { name: "Zoom In" });
    zoomIn.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Zoom Out" })).toHaveFocus();
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: "Zoom In", action: "press" }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(viewport?.style.transform).not.toBe(before));
    await userEvent.click(fit);
    await waitFor(() => expect(viewport?.style.transform).toBe(before));
    const pan = canvas.getByRole("button", { name: "Pan canvas" });
    await userEvent.click(pan);
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Pan canvas" }));
    await userEvent.click(dialog.getByRole("button", { name: "Pan right" }));
    await waitFor(() => expect(viewport?.style.transform).not.toBe(before));
    await userEvent.keyboard("{Escape}");
    await expect(pan).toHaveFocus();
    await userEvent.click(fit);
    await waitFor(() => expect(viewport?.style.transform).toBe(before));
    fit.blur();
  },
};

export const PanControlsOpen: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Pan canvas" }));
    await expect(within(canvasElement.ownerDocument.body).getByRole("dialog", { name: "Pan canvas" })).toBeVisible();
  },
};


export const AtMinimumZoom: Story = {
  args: { zoom: .25 },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const viewport = canvasElement.querySelector<HTMLElement>(".react-flow__viewport");
    const button = within(canvasElement).getByRole("button", { name: "Zoom Out" });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    const transform = viewport?.style.transform;
    await userEvent.click(button);
    await expect(viewport?.style.transform).toBe(transform);
  },
};
export const AtMaximumZoom: Story = {
  args: { zoom: 1.35 },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const viewport = canvasElement.querySelector<HTMLElement>(".react-flow__viewport");
    const button = within(canvasElement).getByRole("button", { name: "Zoom In" });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    const transform = viewport?.style.transform;
    await userEvent.click(button);
    await expect(viewport?.style.transform).toBe(transform);
  },
};
