import type { Meta, StoryObj } from '@storybook/react-vite';
import { WorkspaceShell } from '@narys/ui/components/workspace-shell';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, fn, userEvent, within } from 'storybook/test';

const meta = {
  title: 'Narys/Screens/Workspace',
  component: WorkspaceShell,
  tags: ['narys-catalog'],
  args: { signedIn: false, onSessionAction: fn() },
} satisfies Meta<typeof WorkspaceShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignedOut: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const action = canvas.getByRole('button', { name: 'Sign in with GitHub' });
    await userEvent.tab();
    await expect(action).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onSessionAction).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

export const SignedIn: Story = {
  args: { signedIn: true },
  play: async ({ args }) => {
    const agent = createAgent();
    const controls = agent.snapshot();
    await expect(controls.every(({ label }) => Boolean(label))).toBe(true);
    await expect(controls.map(({ label }) => label)).toContain('Sign out');
    const result = await agent.act({ steps: [{ ref: 'Sign out', action: 'press' }] });
    await expect(result.ok).toBe(true);
    await expect(args.onSessionAction).toHaveBeenCalledOnce();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const action = within(canvasElement).getByRole('button', { name: 'Sign in with GitHub' });
    await expect(action).toBeDisabled();
    await expect(action).toHaveAttribute('aria-busy', 'true');
  },
};

export const Failure: Story = {
  args: { failure: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not sign in');
    await expect(canvas.getByRole('button', { name: 'Sign in with GitHub' })).toBeEnabled();
  },
};
