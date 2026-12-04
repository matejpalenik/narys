import { createAgent } from "@ui-sdk/react/agent";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { NarysRepositoryExtraction } from "./NarysRepositoryExtraction";
import { nativeRepositoryCanvasPresentation } from "./native-shadcn/RepositoryCanvas";
import { NativeRepositoryWorkspace } from "./native-shadcn/RepositoryWorkspace";
import nativeTheme from "./native-shadcn/theme.css?inline";
import { narysRepositoryIndex } from "./narys-repository-fixture";
import { exerciseRepositoryDesign } from "./repository-design-interactions";
import "./repository-design-exploration.css";
import "./repository-workbench-layouts.css";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Narys design explorations",
  id: "narys-architecture-canvas-narys-full-repository",
  component: NarysRepositoryExtraction,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof NarysRepositoryExtraction>;

export default meta;

export const CompactNeutral: StoryObj<typeof meta> = {
  name: "Compact neutral",
  args: { direction: "compact-neutral" },
  play: exerciseRepositoryDesign,
};

export const MatteGraphite: StoryObj<typeof meta> = {
  name: "Matte graphite",
  args: { direction: "matte-graphite" },
  play: exerciseRepositoryDesign,
};

export const CanvasStudio: StoryObj<typeof meta> = {
  name: "Canvas studio",
  args: { direction: "canvas-studio" },
  play: exerciseRepositoryDesign,
};

export const DependencyReview: StoryObj<typeof meta> = {
  name: "Dependency review",
  args: { direction: "dependency-review" },
  play: exerciseRepositoryDesign,
};

export const EvidenceDock: StoryObj<typeof meta> = {
  name: "Evidence dock",
  args: { direction: "evidence-dock" },
  play: exerciseRepositoryDesign,
};

export const NativeShadcn: StoryObj<typeof meta> = {
  name: "Native shadcn/ui",
  render: () => <NativeRepositoryWorkspace />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    async function showView(name: "Files" | "Components") {
      if (!page.queryByRole("button", { name })) {
        await userEvent.click(canvas.getByRole("button", { name: "Toggle repository sidebar" }));
      }
      await userEvent.click(page.getByRole("button", { name }));
    }

    await expect(canvas.getByRole("heading", { name: "Narys web server" })).toBeVisible();
    const dependencies = within(canvas.getByRole("table", { name: "Component dependencies" }));
    await userEvent.click(dependencies.getByRole("button", { name: "Inspect Workspace SQLite" }));
    await expect(canvas.getByRole("heading", { name: "Workspace SQLite" })).toBeVisible();

    await userEvent.click(canvas.getByRole("tab", { name: "Source" }));
    await expect(canvas.getByRole("link", { name: "View compose.yaml L4-L12 on GitHub" }))
      .toHaveAttribute("href", narysRepositoryIndex.sourceRoot + "compose.yaml#L4-L12");

    await showView("Files");
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search files" }), "workspace-runtime.ts");
    const runtime = "apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts";
    await expect(canvas.getByRole("link", { name: runtime }))
      .toHaveAttribute("href", narysRepositoryIndex.sourceRoot + runtime);

    await showView("Components");
    await userEvent.click(canvas.getByRole("button", { name: "Narys web server" }));
    canvas.getByRole("heading", { name: "Narys web server" }).blur();
    canvasElement.ownerDocument.defaultView?.scrollTo(0, 0);
  },
};

export const NativeShadcnCanvas: StoryObj<typeof meta> = {
  name: "Native shadcn/ui canvas",
  render: () => <>
    <style data-native-shadcn-theme>{nativeTheme}</style>
    <NarysRepositoryExtraction presentation={nativeRepositoryCanvasPresentation} />
  </>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const graph = canvas.getByRole("region", { name: "Algorithm control flow" });
    const viewport = graph.querySelector<HTMLElement>(".react-flow__viewport");
    const server = graph.querySelector<HTMLElement>('[data-id="server"]');
    await expect(viewport).toBeInTheDocument();
    await expect(server).toBeInTheDocument();
    const controls = within(canvas.getByRole("group", { name: "Canvas view" }));
    await userEvent.click(controls.getByRole("button", { name: "Fit canvas" }));
    await waitFor(() => expect(viewport?.style.transform).toContain("scale("));
    const initialViewport = viewport?.style.transform;
    const agent = createAgent();
    const zoom = await agent.act({ steps: [{ ref: "Zoom in", action: "press" }] });
    await expect(zoom.error).toBeUndefined();
    await waitFor(() => expect(viewport?.style.transform).not.toBe(initialViewport));

    const move = within(graph).getByRole("button", { name: "Move Narys web server" });
    const position = server?.style.transform;
    move.focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(server?.style.transform).not.toBe(position));
    await userEvent.keyboard("{ArrowLeft}");

    const expand = within(graph).getByRole("button", { name: "Expand Narys web server" });
    await userEvent.click(expand);
    await expect(expand).toHaveAttribute("aria-expanded", "true");
    await expect(await within(graph).findByRole("button", { name: "Inspect Render workspace entry" })).toBeVisible();
    await userEvent.click(within(graph).getByRole("button", { name: "Collapse Narys web server" }));
    await expect(expand).toHaveAttribute("aria-expanded", "false");

    const inspect = within(graph).getByRole("button", { name: "Inspect Narys web server" });
    await userEvent.click(inspect);
    const inspector = within(canvas.getByRole("complementary", { name: "Narys web server" }));
    await expect(inspector.getByRole("heading", { name: "Narys web server" })).toHaveFocus();
    const path = "apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts";
    await expect(inspector.getByRole("link", { name: `View ${path} L76-L94 on GitHub` }))
      .toHaveAttribute("href", narysRepositoryIndex.sourceRoot + path + "#L76-L94");
    const source = inspector.getByRole("tab", { name: "Source" });
    source.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(inspector.getByRole("tab", { name: "Related" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Escape}");
    await expect(inspect).toHaveFocus();
    await expect(canvas.queryByRole("complementary", { name: "Narys web server" })).not.toBeInTheDocument();
    await userEvent.click(controls.getByRole("button", { name: "Fit canvas" }));
    controls.getByRole("button", { name: "Fit canvas" }).blur();
  },
};
