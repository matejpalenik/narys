import type { Meta, StoryObj } from '@storybook/react-vite';
import { Alert, AlertDescription, AlertTitle } from '@narys/ui/components/alert';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { expect, within } from 'storybook/test';

const meta = {
  title: 'Narys/Primitives/Alert',
  component: Alert,
  tags: ['narys-catalog'],
  parameters: {
    layout: 'centered',
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-md">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Guidance: Story = {
  args: {
    variant: 'info',
    role: 'note',
    children: (
      <>
        <Info aria-hidden="true" />
        <AlertTitle>Choose a node</AlertTitle>
        <AlertDescription>Select a node to inspect its source.</AlertDescription>
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('note')).toHaveTextContent(
      'Select a node to inspect its source.',
    );
    await expect(canvas.queryByRole('alert')).toBeNull();
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const IncompleteCoverage: Story = {
  args: {
    variant: 'warning',
    role: 'status',
    'aria-atomic': true,
    children: (
      <>
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>Incomplete coverage</AlertTitle>
        <AlertDescription>Some changes cannot be classified.</AlertDescription>
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Some changes cannot be classified.',
    );
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

export const SourceUnavailable: Story = {
  args: {
    variant: 'error',
    children: (
      <>
        <CircleAlert aria-hidden="true" />
        <AlertTitle>Source unavailable</AlertTitle>
        <AlertDescription>No source was returned for this selection.</AlertDescription>
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByRole('alert');
    const description = within(alert).getByText('No source was returned for this selection.');
    await expect(description).toBeVisible();
    await expect(getComputedStyle(description).color).toBe(getComputedStyle(alert).color);
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const SourceUnavailableDark: Story = {
  ...SourceUnavailable,
  globals: { theme: 'dark' },
  tags: ['!dev'],
};

export const Default: Story = { args: { ...Guidance.args, variant: 'default' } };
export const Destructive: Story = {
  args: { ...SourceUnavailable.args, variant: 'destructive' },
  play: SourceUnavailable.play,
};
