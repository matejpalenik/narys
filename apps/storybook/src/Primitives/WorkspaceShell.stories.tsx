import type { Meta, StoryObj } from '@storybook/react-vite';
import { WorkspaceShell } from '@narys/ui/components/workspace-shell';
import { createAgent } from '@ui-sdk/react/agent';
import { AnalysisStatus, RepositorySetup } from '@narys/ui/components/repository-setup';
import { useState } from 'react';
import { expect, fn, userEvent, within, screen, waitFor } from 'storybook/test';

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

function Connect({ empty = false }: { empty?: boolean }) {
  const [submitted, setSubmitted] = useState(false);
  return submitted ? (
    <AnalysisStatus state="pending" retry={() => setSubmitted(false)} />
  ) : (
    <RepositorySetup
      onAccepted={() => setSubmitted(true)}
      target={{ kind: 'picker' }}
      source={{
        repositories: async () =>
          empty
            ? []
            : [
                {
                  repositoryId: 'example/client',
                  fullName: 'Example/client',
                  defaultBranch: 'stable',
                },
                {
                  repositoryId: 'example/server',
                  fullName: 'Example/server',
                  defaultBranch: 'main',
                },
              ],
        branches: async (id) =>
          id === 'example/client' ? ['stable', 'release'] : ['main', 'feature/metrics'],
        submit: async (selection) => {
          if (import.meta.env.NARYS_CATALOG_TEST)
            await expect(selection).toEqual({
              repositoryId: 'example/server',
              branch: 'feature/metrics',
            });
          return undefined;
        },
      }}
    />
  );
}

export const AnalysisUnavailable: Story = {
  args: { signedIn: true, children: <AnalysisStatus state="failed" retry={fn()} /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Analysis did not produce a map');
    await expect(canvas.getByRole('button', { name: 'Refresh workspace' })).toBeEnabled();
  },
};
export const ConnectRepository: Story = {
  args: { signedIn: true, children: <Connect /> },
  play: async ({ canvasElement }) => {
    if (!import.meta.env.NARYS_CATALOG_TEST) return;
    const canvas = within(canvasElement);
    const build = canvas.getByRole('button', { name: 'Build architecture map' });
    await expect(build).toBeDisabled();
    const input = canvas.getByRole('combobox', { name: 'Repository' });
    await waitFor(() => expect(input).toBeEnabled());
    await userEvent.type(input, 'client');
    await userEvent.click(await screen.findByRole('option', { name: 'Example/client' }));
    const branch = canvas.getByRole('combobox', { name: 'Branch' });
    await waitFor(() => expect(branch).toHaveTextContent('stable'));
    await userEvent.clear(input);
    await userEvent.type(input, 'server');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(branch).toHaveTextContent('main'));
    await userEvent.click(branch);
    await userEvent.click(await screen.findByRole('option', { name: 'feature/metrics' }));
    await expect(branch).toHaveTextContent('feature/metrics');
    build.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByRole('status')).toHaveTextContent('Analysis pending');
  },
};
export const NoRepositories: Story = {
  args: { signedIn: true, children: <Connect empty /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('No repositories');
    await expect(canvas.getByRole('button', { name: 'Build architecture map' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Refresh choices' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('No repositories');
  },
};
