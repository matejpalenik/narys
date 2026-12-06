import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { snapshot } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { CanvasProjectBar } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasProjectBar";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Project Bar",
  component: CanvasProjectBar,
  decorators: [withCanvasTheme],
} satisfies Meta<typeof CanvasProjectBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PinnedRepository: Story = {
  args: { snapshot },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    await expect(within(canvasElement).getByRole("link", { name: /Source at/ })).toHaveAttribute("href", snapshot.url);
  },
};

export const IllustrativeSystem: Story = {};
export const LongRepositoryName: Story = {
  args: { snapshot: { ...snapshot, repository: "organization/platform-architecture-and-repository-analysis" } },
};
