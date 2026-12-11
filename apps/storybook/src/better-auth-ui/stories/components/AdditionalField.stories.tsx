import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import {
  AdditionalField,
  type AdditionalFieldProps,
} from '../../registry/components/auth/additional-field';
import { AuthProvider } from '../../registry/components/auth/auth-provider';
import { FieldGroup } from '../../registry/components/ui/field';
import { createStoryQueryClient, storyActions, storyAuthClient } from '../support/story-fixtures';

type FieldPreviewProps = Pick<AdditionalFieldProps, 'field' | 'value'>;

function FieldPreview({ field, value: initialValue }: FieldPreviewProps) {
  const [queryClient] = useState(createStoryQueryClient);
  const [value, setValue] = useState(initialValue);

  return (
    <AuthProvider
      authClient={storyAuthClient}
      navigate={storyActions.navigate}
      queryClient={queryClient}
    >
      <FieldGroup className="w-80 max-w-[calc(100vw-2rem)]">
        <AdditionalField
          name={field.name}
          field={field}
          value={value}
          onChange={setValue}
          onBlur={() => {}}
        />
      </FieldGroup>
    </AuthProvider>
  );
}

const meta = {
  title: 'Narys/Primitives/Better Auth/Additional field',
  component: FieldPreview,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  render: (args) => <FieldPreview key={args.field.name} {...args} />,
} satisfies Meta<typeof FieldPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {
  args: {
    field: { name: 'displayName', label: 'Display name', type: 'string', required: true },
    value: 'Ada Lovelace',
  },
};

export const Selection: Story = {
  args: {
    field: {
      name: 'department',
      label: 'Department',
      type: 'string',
      inputType: 'select',
      options: [
        { label: 'Design', value: 'design' },
        { label: 'Engineering', value: 'engineering' },
      ],
    },
    value: 'design',
  },
};

export const Switch: Story = {
  args: {
    field: {
      name: 'productUpdates',
      label: 'Product updates',
      type: 'boolean',
      inputType: 'switch',
    },
    value: true,
  },
};

export const SwitchKeyboardAndAgent: Story = {
  args: Switch.args,
  tags: ['!dev'],
  play: async ({ canvas, userEvent }) => {
    const control = canvas.getByRole('switch', { name: 'Product updates' });
    await userEvent.tab();
    await expect(control).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(control).not.toBeChecked();

    const agent = createAgent();
    const entry = agent.snapshot().find((item) => item.label === 'Product updates' && !item.offPage);
    if (!entry) throw new Error('The agent could not find Product updates');
    const result = await agent.act({ steps: [{ ref: entry.ref, action: 'toggle' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(control).toBeChecked();
  },
};

export const SearchableFieldKeyboard: Story = {
  args: {
    field: {
      name: 'departmentSearch',
      label: 'Department search',
      type: 'string',
      inputType: 'combobox',
      options: [
        { label: 'Design', value: 'design' },
        { label: 'Engineering', value: 'engineering' },
      ],
    },
    value: null,
  },
  tags: ['!dev'],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const input = canvas.getByRole('combobox', { name: 'Department search' });
    await userEvent.type(input, 'Eng');
    const option = within(canvasElement.ownerDocument.body).getByRole('option', { name: 'Engineering' });
    await waitFor(async () => await expect(option).toBeVisible());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(input).toHaveValue('Engineering');
  },
};

export const CalendarKeyboard: Story = {
  args: {
    field: { name: 'startDate', label: 'Start date', type: 'date', inputType: 'date' },
    value: new Date(2026, 9, 16, 12),
  },
  tags: ['!dev'],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const trigger = canvas.getByRole('button', { name: 'Start date' });
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(async () => await expect(body.getByRole('grid', { name: /October 2026/i })).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await waitFor(async () => await expect(trigger).toHaveFocus());
  },
};

export const SliderKeyboard: Story = {
  args: {
    field: {
      name: 'reminderInterval',
      label: 'Reminder interval',
      type: 'number',
      inputType: 'slider',
      min: 5,
      max: 60,
      step: 5,
    },
    value: 15,
  },
  tags: ['!dev'],
  play: async ({ canvas, userEvent }) => {
    const slider = canvas.getByRole('slider', { name: 'Reminder interval' });
    await userEvent.tab();
    await expect(slider).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByText('20')).toBeVisible();
  },
};
