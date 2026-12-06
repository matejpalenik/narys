import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { repository, serverPath } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { RepositoryFileTree } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryFileTree";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Repository File Tree",
  component: RepositoryFileTree,
  decorators: [withCanvasTheme],
  args: { sourceRoot: repository.sourceRoot, contents: {
    folders: new Map([["runtime", { folders: new Map(), files: [serverPath] }]]), files: ["README.md"],
  } },
  render: args => <div className="expandable-code-map" data-open><RepositoryFileTree {...args} /></div>,
} satisfies Meta<typeof RepositoryFileTree>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FolderAndFile: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: /README.md/ })).toBeVisible();
    await userEvent.click(canvas.getByText("runtime", { exact: true }));
    await expect(await canvas.findByRole("link", { name: /workspace-runtime.ts/ })).toBeVisible();
  },
};
