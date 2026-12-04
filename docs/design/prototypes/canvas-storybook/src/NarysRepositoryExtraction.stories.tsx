import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { ComponentProps } from "react";
import { RepositoryFirstMap } from "../../../../../apps/narys/src/feature/architecture/ui/repository-first-map";
import { GitHubSessionControl } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-entry";
import "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css";
import { fullRepositoryFixture as fixture } from "./full-repository-publication-fixture";

const args: ComponentProps<typeof RepositoryFirstMap> = {
  repository: fixture.repository,
  branch: fixture.analysis.branch,
  analysis: fixture.analysis,
  summary: fixture.map,
  sessionAction: <GitHubSessionControl signedIn onAction={() => undefined} />,
  readFiles: async ({ commit, parent, search, cursor }) => fixture.read(new URLSearchParams({
    kind: "files", commit,
    ...(parent ? { parent } : {}), ...(search ? { search } : {}), ...(cursor ? { cursor } : {}),
  })).files!,
  readComponents: async (publicationId, commit, scopeId) => fixture.read(
    new URLSearchParams({ kind: "components", publicationId, commit, scopeId }),
  ).map,
  readComponentSearch: async (publicationId, commit, search) => fixture.read(
    new URLSearchParams({ kind: "component-search", publicationId, commit, search }),
  ).componentSearch!,
  readObservation: async (publicationId, commit, selection) => fixture.read(new URLSearchParams({
    kind: "observation", publicationId, commit, scopeId: selection.scopeId, claimId: selection.claimId,
  })).observation,
};

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Architecture Canvas",
  component: RepositoryFirstMap,
  parameters: { layout: "fullscreen", controls: { disable: true } },
  args,
} satisfies Meta<typeof RepositoryFirstMap>;

export default meta;
export const FullRepository: StoryObj<typeof meta> = {
  name: "Narys full repository",
  parameters: { __id: "narys-architecture-canvas-ontology-guided-extraction-narys--full-repository" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const codeMap = within(canvas.getByRole("navigation", { name: "Code map" }));
    const graph = within(await canvas.findByRole("region", { name: "Algorithm control flow" }));
    const worker = await graph.findByRole("button", { name: /^Focus .*Analysis worker on canvas$/ });
    const viewport = canvasElement.querySelector<HTMLElement>(".react-flow__viewport")!;
    await waitFor(() => expect(viewport.style.transform).not.toBe("translate(0px, 0px) scale(1)"));
    const before = viewport.style.transform;
    await userEvent.click(graph.getByRole("button", { name: "Zoom In" }));
    await waitFor(() => expect(viewport.style.transform).not.toBe(before));
    const zoomed = viewport.style.transform;
    await userEvent.click(codeMap.getByRole("button", { name: "Expand Narys web server" }));
    await expect(await graph.findByRole("button", { name: "Inspect Render workspace entry" })).toBeVisible();
    const renders = graph.getByRole("button", { name: "Renders Workspace in the browser" });
    await userEvent.click(renders);
    await expect(renders).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(renders);
    await expect(renders).toHaveAttribute("aria-expanded", "false");
    await expect(graph.getByRole("button", { name: "Calls GitHub sign-in and repository access" })).toBeInTheDocument();
    await userEvent.click(codeMap.getByRole("button", { name: /^Expand POST .*setup$/ }));
    const rejection = graph.getByRole("button", { name: "Inspect Return a validation error" });
    await expect(rejection.closest(".posthog-flow-state")).toHaveAttribute("data-kind", "return");
    await expect(graph.getByRole("img", { name: /From POST .*setup to Validate the setup request/ })).toBeInTheDocument();
    await expect(graph.getByRole("img", { name: /Validate the setup request → Return a validation error: Rejected/ })).toBeInTheDocument();
    await expect(graph.queryByRole("button", { name: /^Rejected.*Inspect/ })).not.toBeInTheDocument();
    await expect(await graph.findByRole("img", { name: /^Authorize and pin the area → GitHub: .*Reads/ })).toBeInTheDocument();
    await userEvent.click(codeMap.getByRole("button", { name: /^Collapse POST .*setup$/ }));
    await expect(viewport.style.transform).toBe(zoomed);
    await userEvent.click(worker);
    await expect(codeMap.getByRole("button", { name: "Focus Analysis worker on canvas" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(graph.getByRole("button", { name: "Clear focus" }));
    await expect(worker).toHaveAttribute("aria-pressed", "false");
    await expect(viewport.style.transform).toBe(zoomed);

    const inspect = graph.getByRole("button", { name: /^Inspect Narys web server$/ });
    await userEvent.click(inspect);
    const inspector = within(canvas.getByRole("complementary", { name: "Narys web server" }));
    await expect(inspector.getByRole("heading", { name: "Narys web server" })).toHaveFocus();
    const serverPath = "apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts";
    const pinned = "https://github.com/" + fixture.repository + "/blob/" + fixture.analysis.commit;
    await expect(inspector.getByRole("link", { name: /workspace-runtime.ts/ })).toHaveAttribute("href", pinned + "/" + serverPath + "#L76-L94");
    await userEvent.keyboard("{Escape}");
    await expect(inspect).toHaveFocus();

    await userEvent.click(codeMap.getByRole("radio", { name: "Files" }));
    await userEvent.type(codeMap.getByRole("searchbox", { name: "Filter by file path" }), "workspace-runtime.ts");
    await expect(await codeMap.findByRole("link", { name: serverPath })).toHaveAttribute("href", pinned + "/" + serverPath);
    await userEvent.click(codeMap.getByRole("radio", { name: "Components" }));
    await userEvent.click(codeMap.getByRole("button", { name: "Return to overview" }));
  },
};

export const PartialCoverage: StoryObj<typeof meta> = {
  args: { analysis: { ...fixture.analysis, firstMap: {
    status: "partial", publicationId: fixture.publicationId,
    scopes: [{ id: "worker", label: "Analysis worker", phase: "verification", status: "unresolved", reason: "A worker handoff could not be verified.", reportedReason: true }],
  } } },
};

export const MapUnavailable: StoryObj<typeof meta> = {
  args: { summary: { status: "unavailable" }, analysis: { ...fixture.analysis, firstMap: {
    status: "unavailable", publicationId: null,
    scopes: [{ id: "worker", label: "Analysis worker", phase: "extraction", status: "failed", reason: "managed-turn-failed" }],
  } } },
};
