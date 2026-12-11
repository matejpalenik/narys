import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { repository, serverPath } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { RepositoryFileIndex } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryFileIndex";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Repository File Index",
  component: RepositoryFileIndex,
  decorators: [withCanvasTheme],
  args: { index: repository },
  render: args => <div className="expandable-code-map" data-open><RepositoryFileIndex {...args} /></div>,
} satisfies Meta<typeof RepositoryFileIndex>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WholeRepository: Story = {};
export const MatchingFile: Story = {
  args: { locateFile: { target: "component", canLocate: path => path === serverPath, open: fn() } },
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const search = canvas.getByRole("searchbox", { name: "Search tracked files" });
    await userEvent.type(search, "workspace-runtime.ts");
    await expect(canvas.getByRole("status")).toHaveTextContent(`1 of ${repository.paths.length} files`);
    await expect(canvas.getByRole("link", { name: `Open ${serverPath} on GitHub` }))
      .toHaveAttribute("href", repository.sourceRoot + serverPath);
    await userEvent.click(canvas.getByRole("button", { name: `Locate component for ${serverPath}` }));
    await expect(args.locateFile?.open).toHaveBeenCalledWith(serverPath);
  },
};
export const NoMatches: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), "unknown-file.ts");
    await expect(canvas.getByRole("status")).toHaveTextContent(`0 of ${repository.paths.length} files`);
    await expect(canvas.queryByRole("listitem")).not.toBeInTheDocument();
  },
};
export const MoreMatches: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), ".ts");
    await expect(canvas.getAllByRole("listitem")).toHaveLength(50);
    await userEvent.click(canvas.getByRole("button", { name: "Show more matches" }));
    await expect(canvas.getAllByRole("listitem")).toHaveLength(100);
  },
};
export const ScopedToComponent: Story = {
  args: { index: { ...repository, areas: { server: { title: "Narys web server", paths: [serverPath] } } }, active: "server" },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent("1 file · Narys web server");
    await userEvent.click(canvas.getByRole("button", { name: "Search whole repository" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Whole repository");
    await userEvent.click(canvas.getByRole("button", { name: "Limit to Narys web server" }));
  },
};


const lastFiles = Array.from({ length: 51 }, (_, index) => `src/module-${index + 1}.ts`);
export const FinalPage: Story = {
  args: { index: { ...repository, paths: lastFiles } },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), "module");
    const more = canvas.getByRole("button", { name: "Show more matches" });
    more.focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.queryByRole("button", { name: "Show more matches" })).not.toBeInTheDocument();
    await expect(canvas.getByRole("link", { name: "Open src/module-51.ts on GitHub" })).toHaveFocus();
  },
};
