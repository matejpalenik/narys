import { createAgent } from "@ui-sdk/react/agent";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Input } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Input";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Input",
  component: Input,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
  args: { name: "component", placeholder: "e.g. Workspace…", autoComplete: "off" },
  render: args => <label className="narys-field-label">Component name<Input {...args} /></label>,
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: "Component name" });
    const style = getComputedStyle(field);
    await expect(style).toMatchObject({
      backgroundColor: "rgb(244, 244, 244)",
      borderBottomWidth: "1px",
      borderTopWidth: "0px",
    });
    await expect(field.getBoundingClientRect().height).toBe(40);
    await userEvent.type(field, "Web server");
    await expect(field).toHaveValue("Web server");
    const result = await createAgent().act({ steps: [{ ref: "Component name", action: "setValue", args: ["Worker"] }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(field).toHaveValue("Worker");
  },
};
export const Filled: Story = { args: { defaultValue: "Web server" } };
export const ReadOnly: Story = { args: { defaultValue: "Web server", readOnly: true } };
export const Disabled: Story = { args: { disabled: true } };
export const Invalid: Story = {
  args: { "aria-invalid": true, "aria-describedby": "component-name-error" },
  render: args => <>
    <label className="narys-field-label">Component name<Input {...args} /></label>
    <p className="narys-field-error" id="component-name-error">Enter the name of a repository component.</p>
  </>,
};
