import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { GitTreePath } from "../../../../../apps/narys/src/feature/architecture/domain/git-tree-path";
import { RepositoryOnboarding, type RepositoryOnboardingAnalysis } from "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding";
import { PinnedFilesPageSchema, type RepositoryFilesPage } from "../../../../../apps/narys/src/feature/architecture/repository-files-contract";
import type { ReadRepositoryFiles } from "../../../../../apps/narys/src/feature/architecture/ui/code-map";
import snapshot from "./narys-repository-inventory.fixture.json";
import "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css";

const files = new Map<string, Omit<RepositoryFilesPage["entries"][number], "sourcePath">>();
for (const path of snapshot.paths) {
  files.set(path, { id: path, path: GitTreePath.fromText(path), mode: "100644" });
  let parent = path;
  while (parent.includes("/")) {
    parent = parent.slice(0, parent.lastIndexOf("/"));
    files.set(parent, { id: parent, path: GitTreePath.fromText(parent), mode: "040000" });
  }
}
const filenameCases = {
  "legacy-byte": "legacy-%FF.txt",
  "legacy-percent": "legacy-%25FF.txt",
  "space-only": " ",
  "spaces-only": "  ",
  "single-space": "a b.txt",
  "repeated-space": "a  b.txt",
  "leading-space": " a b.txt",
  "trailing-space": "a b.txt ",
  "long-space-run": "a" + " ".repeat(40) + "b.txt",
};
for (const [id, path] of Object.entries(filenameCases)) {
  files.set(id, { id, path, mode: "100644" });
}
const listing = [...files.values()].map((entry, index) => ({
  ...entry,
  id: "00000000-0000-4000-8000-" + (index + 1).toString(16).padStart(12, "0"),
}));
const readFiles: ReadRepositoryFiles = async ({ commit, parent, search, cursor, signal }) => {
  signal.throwIfAborted();
  if (commit !== snapshot.revision) throw new Error("The files belong to another revision.");
  const searchKey = search === undefined ? "" : GitTreePath.searchText(search).toLowerCase();
  const parentPath = parent === undefined ? "" : listing.find((entry) => entry.id === parent && entry.mode === "040000")?.path;
  if (parentPath === undefined) throw new Error("Unknown directory in the pinned inventory.");
  const values = listing.filter(({ path, mode }) => searchKey
    ? mode !== "040000" && path.toLowerCase().includes(searchKey)
    : (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "") === parentPath);
  const sorted = values.sort((left, right) => left.path.localeCompare(right.path));
  const offset = cursor === undefined ? 0 : sorted.findIndex(({ id }) => id === cursor) + 1;
  if (cursor !== undefined && offset === 0) throw new Error("Cursor does not belong to this page.");
  const entries = sorted.slice(offset, offset + 100).map((entry) => ({
    ...entry,
    path: GitTreePath.display(entry.path),
    sourcePath: GitTreePath.forSourceUrl(entry.path),
  }));
  return PinnedFilesPageSchema.parse({ revision: commit, entries, nextCursor: sorted[offset + 100] ? entries.at(-1)?.id ?? null : null });
};
const analysis = {
  branch: "main", commit: snapshot.revision, sourceUrl: "https://github.com/" + snapshot.repository,
};
const pending: RepositoryOnboardingAnalysis = { ...analysis, filesReady: false, status: "running", coverage: [] };
const ready: RepositoryOnboardingAnalysis = {
  ...analysis, filesReady: true, status: "checked",
  coverage: [
    { project: "apps/narys", status: "checked", reason: null },
    { project: "docs/design/prototypes/canvas-storybook", status: "unexamined", reason: "excluded-by-narysignore" },
    { project: "tools", status: "unresolved", reason: "missing-build-context" },
    { project: "packages/legacy", status: "unexamined", reason: "outside-typescript-project" },
  ],
};

function Walkthrough() {
  const [current, setCurrent] = useState<RepositoryOnboardingAnalysis>();
  return <RepositoryOnboarding repository={snapshot.repository} branch={analysis.branch} analysis={current}
    readFiles={readFiles} onConfirm={() => {
      setCurrent(pending);
      window.setTimeout(() => setCurrent({ ...pending, filesReady: true }), 2000);
      window.setTimeout(() => setCurrent(ready), 4000);
    }} />;
}

const meta = {
  title: "Narys/Architecture Canvas/Repository onboarding",
  id: "narys-architecture-canvas-managed-repository-workspace",
  component: RepositoryOnboarding,
  parameters: { layout: "fullscreen" },
  args: { repository: snapshot.repository, branch: analysis.branch, readFiles },
} satisfies Meta<typeof RepositoryOnboarding>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Onboarding: Story = { render: () => <Walkthrough /> };
export const Indexing: Story = { args: { analysis: pending } };
export const WaitingToRetry: Story = {
  args: { analysis: { ...pending, status: "failed" } },
};
export const PinnedFiles: Story = {
  args: { analysis: ready },
  tags: ["narys-catalog"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const files = within(canvas.getByRole("navigation", { name: "Code map" }));
    const search = files.getByRole("searchbox", { name: "Filter by file path" });
    await userEvent.type(search, "ARCHITECTURE.md");
    const architecture = await files.findByRole("link", { name: "ARCHITECTURE.md" });
    await expect(architecture).toHaveAttribute(
      "href", analysis.sourceUrl + "/blob/" + snapshot.revision + "/ARCHITECTURE.md"
    );
  },
};
