import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { withCanvasTheme } from "../component-preview";
import { SearchInput } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/SearchInput";

function SearchInputExample({ value, onValueChange, ...args }: ComponentProps<typeof SearchInput>) {
  const [query, setQuery] = useState(value);
  return <section className="code-source-search">
    <SearchInput {...args} value={query} onValueChange={next => { setQuery(next); onValueChange(next); }} />
  </section>;
}

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Search Input",
  component: SearchInputExample,
  decorators: [withCanvasTheme],
  args: { value: "", "aria-label": "Find a node on this canvas", placeholder: "Find a node on this canvas", onValueChange: fn() },
  render: args => <div className="expandable-code-map" data-open><SearchInputExample key={args.value} {...args} /></div>,
} satisfies Meta<typeof SearchInputExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Filled: Story = {
  args: { value: "Narys" },
  play: async ({ canvasElement, args, globals }) => {
    if (globals.locale !== "en") return;
    const search = within(canvasElement).getByRole("searchbox");
    await expect(search).toHaveValue("Narys");
    await userEvent.type(search, " web server");
    await expect(args.onValueChange).toHaveBeenLastCalledWith("Narys web server");
    await userEvent.clear(search);
    await userEvent.type(search, "Narys");
    search.blur();
  },
};
