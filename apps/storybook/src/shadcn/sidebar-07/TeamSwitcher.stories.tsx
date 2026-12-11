import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TeamSwitcher } from '@narys/ui/components/team-switcher';
import { addTeam, teams, withSidebarPreview } from './fixture';

const meta = {
  title: 'Narys/Primitives/Team Switcher',
  component: TeamSwitcher,
  tags: ['narys-catalog'],
  decorators: [withSidebarPreview],
  args: { teams, onAddTeam: addTeam },
} satisfies Meta<typeof TeamSwitcher>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

export const SwitchTeam: StoryObj<typeof meta> = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: /Acme Inc/ }));
    await userEvent.click(await body.findByRole('menuitem', { name: /Acme Corp/ }));
    const selected = canvas.getByRole('button', { name: /Acme Corp/ });
    await expect(selected).toBeVisible();
    await userEvent.click(selected);
    await userEvent.click(await body.findByRole('menuitem', { name: 'Acme Inc' }));
  },
};
