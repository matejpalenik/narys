import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { RepositoryOnboarding } from "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding";
import type { RepositoryAnalysisView, RepositoryFilesPage } from "../../../../../apps/narys/src/feature/architecture/view-contract";
import type { ReadRepositoryFiles } from "../../../../../apps/narys/src/feature/architecture/ui/code-map";
import snapshot from "./narys-repository-canvas.json";
import "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css";

const sourcePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const files = new Map<string, RepositoryFilesPage["entries"][number]>();
for (const path of snapshot.paths) {
  files.set(path, { id: path, path, sourcePath: sourcePath(path), mode: "100644" });
  let parent = path;
  while (parent.includes("/")) {
    parent = parent.slice(0, parent.lastIndexOf("/"));
    files.set(parent, { id: parent, path: parent, sourcePath: sourcePath(parent), mode: "040000" });
  }
}
files.set("legacy-byte", { id: "legacy-byte", path: "legacy-\\xFF.txt", sourcePath: "legacy-%FF.txt", mode: "100644" });
files.set("legacy-percent", { id: "legacy-percent", path: "legacy-%FF.txt", sourcePath: "legacy-%25FF.txt", mode: "100644" });
files.set("space-only", { id: "space-only", path: "\\u0020", sourcePath: "%20", mode: "100644" });
files.set("spaces-only", { id: "spaces-only", path: "\\u0020\\u0020", sourcePath: "%20%20", mode: "100644" });
const readFiles: ReadRepositoryFiles = async ({ parent, search, cursor }) => {
  const values = [...files.values()].filter(({ path, mode }) => search
    ? mode !== "040000" && path.toLowerCase().includes(search.toLowerCase())
    : (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "") === (parent ?? ""));
  const sorted = values.sort((left, right) => left.path.localeCompare(right.path));
  const offset = cursor === undefined ? 0 : sorted.findIndex(({ id }) => id === cursor) + 1;
  return { entries: sorted.slice(offset, offset + 100), nextCursor: sorted[offset + 100] ? sorted[offset + 99]?.id ?? null : null };
};
const analysis = {
  branch: "main", commit: snapshot.revision, sourceUrl: "https://github.com/" + snapshot.repository,
};
const pending: RepositoryAnalysisView = { ...analysis, filesReady: false, status: "running", coverage: [] };
const ready: RepositoryAnalysisView = {
  ...analysis, filesReady: true, status: "checked",
  coverage: [
    { project: "apps/narys", status: "checked", reason: null },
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
  title: "Narys/Architecture canvas/Managed repository workspace",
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
