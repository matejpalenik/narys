import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { buttonVariants } from '@narys/ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@narys/ui/components/tooltip';

const meta = {
  title: 'Narys/Primitives/Tooltip',
  component: Tooltip,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: {
    children: (
      <>
        <TooltipTrigger className={buttonVariants({ variant: 'outline' })}>Revision</TooltipTrigger>
        <TooltipContent>View the pinned commit</TooltipContent>
      </>
    ),
  },
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const KeyboardHint: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Revision' });
    const document = within(canvasElement.ownerDocument.body);
    await userEvent.tab();
    trigger.focus();
    await waitFor(() => expect(document.getByRole('tooltip')).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.queryByRole('tooltip')).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};
