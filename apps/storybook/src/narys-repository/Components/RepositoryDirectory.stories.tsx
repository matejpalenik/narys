import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { repository, serverPath } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { RepositoryDirectory } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryDirectory";
import { RepositoryFileLink } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryFileLink";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Repository Directory",
  component: RepositoryDirectory,
  decorators: [withCanvasTheme],
  args: { name: "runtime", children: <ul className="repository-files">
    <RepositoryFileLink path={serverPath} sourceRoot={repository.sourceRoot} />
  </ul> },
  render: args => <div className="expandable-code-map" data-open>
    <ul className="repository-files"><RepositoryDirectory {...args} /></ul>
  </div>,
} satisfies Meta<typeof RepositoryDirectory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};
export const Expanded: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("runtime", { exact: true }));
    await expect(await canvas.findByRole("link", { name: `Open ${serverPath} on GitHub` })).toBeVisible();
  },
};
