import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { NavMain } from '@narys/ui/components/nav-main';
import { navItems, withSidebarPreview } from './fixture';

const meta = {
  title: 'Narys/Primitives/Nav Main',
  component: NavMain,
  tags: ['narys-catalog'],
  decorators: [withSidebarPreview],
  args: { items: navItems },
} satisfies Meta<typeof NavMain>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

export const ExpandGroup: StoryObj<typeof meta> = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const models = canvas.getByRole('button', { name: 'Models' });
    await expect(models).toHaveAttribute('aria-expanded', 'false');
    models.focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('link', { name: 'Genesis' })).toBeVisible();
    await userEvent.keyboard(' ');
    await expect(models).toHaveAttribute('aria-expanded', 'false');
  },
};
