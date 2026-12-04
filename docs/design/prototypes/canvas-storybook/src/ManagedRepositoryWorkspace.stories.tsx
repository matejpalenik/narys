import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { GitTreePath } from "../../../../../apps/narys/src/feature/architecture/domain/git-tree-path";
import { RepositoryOnboarding } from "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding";
import type { RepositoryAnalysisView, RepositoryFilesPage } from "../../../../../apps/narys/src/feature/architecture/view-contract";
import type { ReadRepositoryFiles } from "../../../../../apps/narys/src/feature/architecture/ui/code-map";
import snapshot from "./narys-repository-canvas.json";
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
const readFiles: ReadRepositoryFiles = async ({ parent, search, cursor }) => {
  const searchKey = search === undefined ? "" : GitTreePath.searchText(search).toLowerCase();
  const parentPath = parent === undefined ? "" : files.get(parent)?.path;
  const values = [...files.values()].filter(({ path, mode }) => searchKey
    ? mode !== "040000" && path.toLowerCase().includes(searchKey)
    : (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "") === parentPath);
  const sorted = values.sort((left, right) => left.path.localeCompare(right.path));
  const offset = cursor === undefined ? 0 : sorted.findIndex(({ id }) => id === cursor) + 1;
  const entries = sorted.slice(offset, offset + 100).map((entry) => ({
    ...entry,
    path: GitTreePath.display(entry.path),
    sourcePath: GitTreePath.forSourceUrl(entry.path),
  }));
  return { entries, nextCursor: sorted[offset + 100] ? entries.at(-1)?.id ?? null : null };
};
const analysis = {
  branch: "main", commit: snapshot.revision, sourceUrl: "https://github.com/" + snapshot.repository,
};
const pending: RepositoryAnalysisView = { ...analysis, filesReady: false, status: "running", coverage: [] };
const ready: RepositoryAnalysisView = {
  ...analysis, filesReady: true, status: "checked",
  coverage: [
    { project: "apps/narys", status: "checked", reason: null },
    { project: "docs/design/prototypes/canvas-storybook", status: "unexamined", reason: "excluded-by-narysignore" },
    { project: "tools", status: "unresolved", reason: "missing-build-context" },
    { project: "packages/legacy", status: "unexamined", reason: "outside-typescript-project" },
  ],
};

function Walkthrough() {
  const [current, setCurrent] = useState<RepositoryAnalysisView>();
  return <RepositoryOnboarding repository={snapshot.repository} branch={analysis.branch} analysis={current}
    readFiles={readFiles} onConfirm={() => {
      setCurrent(pending);
      window.setTimeout(() => setCurrent({ ...pending, filesReady: true }), 2000);
      window.setTimeout(() => setCurrent(ready), 4000);
    }} />;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Managed repository workspace",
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
export const PinnedFiles: Story = { args: { analysis: ready } };
