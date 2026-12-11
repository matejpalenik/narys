import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { NavUser } from '@narys/ui/components/nav-user';
import { user, UserActions, withSidebarPreview } from './fixture';

const meta = {
  title: 'Narys/Primitives/Nav User',
  component: NavUser,
  tags: ['narys-catalog'],
  decorators: [withSidebarPreview],
  args: { user, children: <UserActions /> },
} satisfies Meta<typeof NavUser>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

export const OpenAccountMenu: StoryObj<typeof meta> = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: /shadcn/ });
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(trigger);
    await waitFor(() => expect(body.getByRole('menuitem', { name: 'Account' })).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
  },
};
