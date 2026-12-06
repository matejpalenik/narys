import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { NavProjects } from '@narys/ui/components/nav-projects';
import { ProjectActions, projects, showMoreProjects, withSidebarPreview } from './fixture';

const meta = {
  title: 'Narys/Primitives/Nav Projects',
  component: NavProjects,
  tags: ['narys-catalog'],
  decorators: [withSidebarPreview],
  args: { projects, renderActions: () => <ProjectActions />, onMore: showMoreProjects },
} satisfies Meta<typeof NavProjects>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

export const OpenProjectActions: StoryObj<typeof meta> = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', {
      name: 'More Design Engineering actions',
    });
    const body = within(canvasElement.ownerDocument.body);
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(body.getByRole('menuitem', { name: 'View Project' })).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
  },
};
