import { createAgent } from "@ui-sdk/react/agent";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { NarysRepositoryExtraction } from "./NarysRepositoryExtraction";
import { repository, serverPath } from "./narys-repository/component-fixtures";
import { canvasControlOverflows } from "./narys-repository/component-geometry";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Architecture Canvas",
  component: NarysRepositoryExtraction,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof NarysRepositoryExtraction>;

export default meta;
export const FullRepository: StoryObj<typeof meta> = {
  name: "Narys full repository",
  args: { dragFromCard: true },
  parameters: { __id: "narys-architecture-canvas-ontology-guided-extraction-narys--full-repository" },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const skip = canvas.getByRole("link", { name: "Skip to graph" });
    skip.focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("region", { name: "Algorithm control flow" })).toHaveFocus();
    const codeMap = within(canvas.getByRole("navigation", { name: "Code map" }));
    const graphElement = canvas.getByRole("region", { name: "Algorithm control flow" });
    const graph = within(graphElement);
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: "Find a node on this canvas", action: "setValue", args: ["Narys web server"] }] });
    await expect(result.error).toBeUndefined();
    const search = codeMap.getByRole("searchbox", { name: "Find a node on this canvas" });
    await waitFor(() => expect(search).toHaveValue("Narys web server"));
    await userEvent.clear(search);
    await userEvent.click(codeMap.getByRole("button", { name: "Expand Narys web server" }));
    await expect(await graph.findByRole("button", { name: "Inspect Render workspace entry" })).toBeVisible();
    await expect(canvasControlOverflows(graphElement)).toEqual([]);
    const relationship = graph.getByRole("button", { name: "Renders Workspace in the browser" });
    await userEvent.click(relationship);
    await expect(relationship).toHaveAttribute("aria-expanded", "true");
    await expect(canvasControlOverflows(graphElement)).toEqual([]);
    await userEvent.click(relationship);
    await expect(relationship).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(codeMap.getByRole("button", { name: "Collapse Narys web server" }));

    const inspect = graph.getByRole("button", { name: "Inspect Narys web server" });
    await userEvent.click(inspect);
    const inspector = within(canvas.getByRole("complementary", { name: "Narys web server" }));
    await expect(inspector.getByRole("heading", { name: "Narys web server" })).toHaveFocus();
    await expect(inspector.getByRole("link", { name: /workspace-runtime.ts/ }))
      .toHaveAttribute("href", repository.sourceRoot + serverPath + "#L76-L94");
    await userEvent.keyboard("{Escape}");
    await expect(inspect).toHaveFocus();
    await expect(canvas.queryByRole("complementary", { name: "Narys web server" })).not.toBeInTheDocument();

    await userEvent.click(codeMap.getByRole("radio", { name: "Files" }));
    await userEvent.type(codeMap.getByRole("searchbox", { name: "Search tracked files" }), "workspace-runtime.ts");
    await expect(codeMap.getByRole("link", { name: `Open ${serverPath} on GitHub` }))
      .toHaveAttribute("href", repository.sourceRoot + serverPath);
    const overview = codeMap.getByRole("button", { name: "Return to overview" });
    await userEvent.click(overview);
    const focus = codeMap.getByRole("button", { name: "Focus Narys web server on canvas" });
    await userEvent.click(focus);
    const card = inspect.closest<HTMLElement>(".react-flow__node");
    if (canvas.getByRole("region", { name: "Algorithm control flow" }).clientWidth <= 730) {
      await waitFor(() => expect(card?.getBoundingClientRect().width).toBeGreaterThanOrEqual(240));
    }
    const tools = within(graph.getByRole("group", { name: "Actions for Narys web server" }));
    const inspectFocused = tools.getByRole("button", { name: "Inspect focused component: Narys web server" });
    const moveFocused = tools.getByRole("button", { name: "Move focused component: Narys web server" });
    for (const control of [inspectFocused, moveFocused]) {
      const size = control.getBoundingClientRect();
      await expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(32);
    }
    await userEvent.click(inspectFocused);
    await expect(canvas.getByRole("heading", { name: "Narys web server" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(inspectFocused).toHaveFocus();

    await userEvent.click(moveFocused);
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Move focused component: Narys web server" }));
    const before = card?.style.transform;
    await expect(dialog.getByRole("button", { name: "Move right" })).toBeVisible();
    const move = await agent.act({ steps: [{ ref: "Move right", action: "press" }] });
    await expect(move.ok, move.error?.message).toBe(true);
    await waitFor(() => expect(card?.style.transform).not.toBe(before));
    await expect(dialog.getByRole("status")).toHaveTextContent("Narys web server moved");
    await userEvent.keyboard("{Escape}");
    await expect(moveFocused).toHaveFocus();
    await userEvent.click(graph.getByRole("button", { name: "Clear focus" }));
    await expect(overview).toBeVisible();
  },
};
