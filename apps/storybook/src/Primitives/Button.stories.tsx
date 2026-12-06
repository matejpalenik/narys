import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Button } from '@narys/ui/components/button';

const meta = {
  title: 'Narys/Primitives/Button',
  component: Button,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: { children: 'Continue', onClick: fn() },
} satisfies Meta<typeof Button>;

export default meta;

export const Default: StoryObj<typeof meta> = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Continue' });
    await expect(getComputedStyle(button).cursor).toBe('pointer');
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
