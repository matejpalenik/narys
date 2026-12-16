import { Label } from '@narys/ui/components/label';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useId } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Input } from '@narys/ui/components/input';

const meta = {
  title: 'Narys/Primitives/Input',
  component: Input,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: { placeholder: 'owner/repository' },
  render: function InputExample(args) {
    const id = useId();
    return (
      <div className="grid w-64 max-w-full gap-2">
        <Label htmlFor={id}>Repository</Label>
        <Input {...args} id={id} />
      </div>
    );
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };

export const EnterRepository: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('textbox', { name: 'Repository' });
    await userEvent.type(input, 'acme/narys');
    await expect(input).toHaveValue('acme/narys');
  },
};

export const Invalid: Story = { args: { 'aria-invalid': true } };
