import { type NavigateFn, type SettingsView, viewPaths } from '@better-auth-ui/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useCallback, useState } from 'react';
import { expect, waitFor } from 'storybook/test';
import { AuthProvider } from '../registry/components/auth/auth-provider';
import { Settings } from '../registry/components/auth/settings/settings';
import { UserButton } from '../registry/components/auth/user/user-button';
import { Toaster } from '../registry/components/ui/toast';
import {
  createStoryQueryClient,
  storyAuthClient,
  StoryLink,
  StoryNavigation,
} from '../stories/support/story-fixtures';

type AccountScreenProps = { view: 'account' | 'security' };

function SettingsScreen({ view }: AccountScreenProps) {
  const [queryClient] = useState(createStoryQueryClient);
  const [activeView, setActiveView] = useState<SettingsView>(view);

  const navigate = useCallback<NavigateFn>(({ to }) => {
    if (to === `/settings/${viewPaths.settings.account}`) setActiveView('account');
    if (to === `/settings/${viewPaths.settings.security}`) setActiveView('security');
  }, []);

  return (
    <StoryNavigation value={navigate}>
      <AuthProvider
        authClient={storyAuthClient}
        Link={StoryLink}
        navigate={navigate}
        queryClient={queryClient}
        socialProviders={['github', 'google']}
      >
        <div className="min-h-dvh bg-background text-foreground">
          <header className="border-b border-border">
            <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-8">
              <span className="font-medium">Narys</span>
              <UserButton />
            </div>
          </header>
          <main className="mx-auto flex max-w-4xl flex-col gap-5 p-4 sm:p-8">
            <h1 className="text-2xl font-semibold">Settings</h1>
            <Settings view={activeView} />
          </main>
        </div>
        <Toaster />
      </AuthProvider>
    </StoryNavigation>
  );
}

const meta = {
  title: 'Narys/Screens/Better Auth/Settings',
  component: SettingsScreen,
  tags: ['narys-catalog'],
  argTypes: { view: { control: 'radio', options: ['account', 'security'] } },
  parameters: { layout: 'fullscreen' },
  render: ({ view }) => <SettingsScreen key={view} view={view} />,
} satisfies Meta<typeof SettingsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Account: Story = { args: { view: 'account' } };
export const Security: Story = { args: { view: 'security' } };

export const SwitchSettingsTab: Story = {
  args: { view: 'account' },
  tags: ['!dev'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Account' }));
    await userEvent.keyboard('{ArrowRight}');
    const securityTab = canvas.getByRole('tab', { name: 'Security' });
    await expect(securityTab).toHaveFocus();
    await expect(securityTab).toHaveAttribute('aria-selected', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(securityTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(async () => {
      await expect(getComputedStyle(securityTab).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    });
    await expect(canvas.getByText('Active sessions', { exact: true })).toBeVisible();
  },
};
