import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { repository, serverPath } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { RepositoryFileLink } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryFileLink";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Repository File Link",
  component: RepositoryFileLink,
  decorators: [withCanvasTheme],
  args: { path: serverPath, sourceRoot: repository.sourceRoot },
  render: args => <div className="expandable-code-map" data-open>
    <ul className="repository-files"><RepositoryFileLink {...args} /></ul>
  </div>,
} satisfies Meta<typeof RepositoryFileLink>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PinnedFile: Story = {};
export const LocateOnCanvas: Story = {
  args: { locateFile: { target: "component", canLocate: () => true, open: fn() } },
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    await userEvent.click(within(canvasElement).getByRole("button", { name: `Locate component for ${serverPath}` }));
    await expect(args.locateFile?.open).toHaveBeenCalledWith(serverPath);
  },
};
export const FullPath: Story = { args: { fullPath: true } };
