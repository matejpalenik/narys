import { createAgent } from "@ui-sdk/react/agent";
import { expect, userEvent, waitFor, within } from "storybook/test";

export async function exerciseRepositoryDesign({ canvasElement }: { canvasElement: HTMLElement }): Promise<void> {
  const canvas = within(canvasElement);
  const codeMap = within(canvas.getByRole("navigation", { name: "Code map" }));
  const showCodeMap = codeMap.queryByRole("button", { name: "Show code map" });
  if (showCodeMap) await userEvent.click(showCodeMap);
  const components = codeMap.getByRole("radio", { name: "Components" });
  const files = codeMap.getByRole("radio", { name: "Files" });

  components.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect(files).toHaveFocus();
  await expect(files).toHaveAttribute("aria-checked", "true");
  await expect(canvas.getByRole("searchbox", { name: "Search tracked files" })).toBeVisible();
  await userEvent.keyboard("{ArrowLeft}");
  await expect(components).toHaveFocus();
  await expect(components).toHaveAttribute("aria-checked", "true");

  const agent = createAgent();
  const search = agent.snapshot().find(entry => !entry.offPage && entry.label === "Find a node on this canvas");
  await expect(search?.actions).toContain("setValue");
  const result = await agent.act({
    steps: [{ ref: "Find a node on this canvas", action: "setValue", args: ["Narys web server"] }],
  });
  await expect(result.error).toBeUndefined();
  const searchbox = canvas.getByRole("searchbox", { name: "Find a node on this canvas" });
  await waitFor(() => expect(searchbox).toHaveValue("Narys web server"));
  await userEvent.clear(searchbox);

  const focusServer = codeMap.getByRole("button", { name: "Focus Narys web server on canvas" });
  await userEvent.click(focusServer);
  await expect(focusServer).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.getByRole("button", { name: "Clear focus" })).toBeVisible();

  const inspectServer = canvas.getByRole("button", { name: "Inspect Narys web server" });
  await userEvent.click(inspectServer);
  await expect(canvas.getByText("Pinned source", { exact: true })).toBeVisible();
  const dependencies = canvas.queryByRole("tab", { name: "Dependencies" });
  if (dependencies) {
    await expect(canvas.getByRole("region", { name: "Direct dependencies" })).toBeVisible();
    dependencies.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Source" })).toHaveAttribute("aria-selected", "true");
  }
  await expect(canvas.getByText("Request services bind concrete adapters", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect(canvas.queryByText("Pinned source", { exact: true })).not.toBeInTheDocument();
  await userEvent.click(codeMap.getByRole("button", { name: "Return to overview" }));
  await expect(canvas.queryByRole("button", { name: "Clear focus" })).not.toBeInTheDocument();
  if (showCodeMap) await userEvent.click(codeMap.getByRole("button", { name: "Hide code map" }));
}
