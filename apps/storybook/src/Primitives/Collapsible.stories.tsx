import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronDown } from 'lucide-react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { buttonVariants } from '@narys/ui/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@narys/ui/components/collapsible';

const meta = {
  title: 'Narys/Primitives/Collapsible',
  component: Collapsible,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: {
    children: (
      <>
        <CollapsibleTrigger className={buttonVariants({ variant: 'outline' })}>
          Repository details
          <ChevronDown aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2 text-sm">Branch main</CollapsibleContent>
      </>
    ),
  },
} satisfies Meta<typeof Collapsible>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Open: Story = { args: { defaultOpen: true } };

export const KeyboardToggle: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Repository details' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(canvas.getByText('Branch main')).toBeVisible());
    await userEvent.keyboard(' ');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  },
};
