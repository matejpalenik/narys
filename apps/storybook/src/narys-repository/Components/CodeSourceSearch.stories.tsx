import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { navigation, server } from "../component-fixtures";
import { withCanvasTheme } from "../component-preview";
import { CodeSourceSearch } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CodeSourceSearch";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Canvas Search",
  component: CodeSourceSearch,
  decorators: [withCanvasTheme],
  args: { entries: navigation.search, label: navigation.searchLabel, onOpen: fn() },
  render: args => <div className="expandable-code-map" data-open><CodeSourceSearch {...args} /></div>,
} satisfies Meta<typeof CodeSourceSearch>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {};
export const MatchingComponent: Story = {
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const search = canvas.getByRole("searchbox");
    await userEvent.type(search, server.title);
    const result = within(await canvas.findByRole("list")).getAllByRole("button")[0];
    await expect(within(result).getByText(server.title, { exact: true })).toBeVisible();
    await expect(result).toBeVisible();
    await userEvent.click(result);
    await expect(args.onOpen).toHaveBeenCalledWith(server.id);
    await expect(search).toHaveValue("");
    await userEvent.type(search, server.title);
    search.blur();
  },
};
export const NoMatches: Story = {
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), "unknown-component");
    await expect(canvas.getByRole("status")).toHaveTextContent("No matches");
  },
};
