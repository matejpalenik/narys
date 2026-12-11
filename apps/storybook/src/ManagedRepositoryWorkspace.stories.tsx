import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { RepositoryOnboarding, type RepositoryOnboardingAnalysis } from "@narys/ui/legacy/workspace/repository-onboarding";
import type { ReadRepositoryFiles, RepositoryFilesPage } from "@narys/ui/legacy/workspace/code-map";
import snapshot from "./narys-repository-inventory.fixture.json";
import "@narys/ui/legacy/workspace/repository-onboarding.css";

type FileEntry = RepositoryFilesPage["entries"][number];
const files = new Map<string, Omit<FileEntry, "id">>();
const repositoryUrlPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
for (const path of snapshot.paths) {
  files.set(path, { path, sourcePath: repositoryUrlPath(path), mode: "100644" });
  let parent = path;
  while (parent.includes("/")) {
    parent = parent.slice(0, parent.lastIndexOf("/"));
    files.set(parent, { path: parent, sourcePath: repositoryUrlPath(parent), mode: "040000" });
  }
}
const filenameCases = [
  ["legacy-%FF.txt", "legacy-\\xFF.txt", "legacy-%FF.txt"],
  ["legacy-%25FF.txt", "legacy-%FF.txt", "legacy-%25FF.txt"],
  [" ", "\\u0020", "%20"],
  ["  ", "\\u0020\\u0020", "%20%20"],
  ["a b.txt", "a b.txt", "a%20b.txt"],
  ["a  b.txt", "a\\u0020\\u0020b.txt", "a%20%20b.txt"],
  [" a b.txt", "\\u0020a b.txt", "%20a%20b.txt"],
  ["a b.txt ", "a b.txt\\u0020", "a%20b.txt%20"],
  ["a" + " ".repeat(40) + "b.txt", "a" + "\\u0020".repeat(40) + "b.txt", "a" + "%20".repeat(40) + "b.txt"],
] as const;
for (const [key, path, sourcePath] of filenameCases) {
  files.set(key, { path, sourcePath, mode: "100644" });
}
const listing = [...files].map(([key, entry], index) => ({
  key,
  entry: { ...entry, id: "00000000-0000-4000-8000-" + (index + 1).toString(16).padStart(12, "0") },
}));
const readFiles: ReadRepositoryFiles = async ({ commit, parent, search, cursor, signal }) => {
  signal.throwIfAborted();
  if (commit !== snapshot.revision) throw new Error("The files belong to another revision.");
  const searchKey = search?.toLowerCase();
  const parentPath = parent === undefined ? "" : listing.find(({ entry }) => entry.id === parent && entry.mode === "040000")?.key;
  if (parentPath === undefined) throw new Error("Unknown directory in the pinned inventory.");
  const values = listing.filter(({ key, entry }) => searchKey
    ? entry.mode !== "040000" && (key.toLowerCase().includes(searchKey) || entry.path.toLowerCase().includes(searchKey))
    : (key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : "") === parentPath);
  const sorted = values.sort((left, right) => left.key.localeCompare(right.key));
  const offset = cursor === undefined ? 0 : sorted.findIndex(({ entry }) => entry.id === cursor) + 1;
  if (cursor !== undefined && offset === 0) throw new Error("Cursor does not belong to this page.");
  const entries = sorted.slice(offset, offset + 100).map(({ entry }) => entry);
  return { entries, nextCursor: sorted[offset + 100] ? entries.at(-1)?.id ?? null : null };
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
