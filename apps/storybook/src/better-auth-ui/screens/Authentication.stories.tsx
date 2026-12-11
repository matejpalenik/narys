import { authQueryKeys, viewPaths, type AuthView, type NavigateFn } from '@better-auth-ui/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useCallback, useState } from 'react';
import { expect } from 'storybook/test';
import { Auth } from '../registry/components/auth/auth';
import { AuthProvider } from '../registry/components/auth/auth-provider';
import { Settings } from '../registry/components/auth/settings/settings';
import { Toaster } from '../registry/components/ui/toast';
import {
  createStoryQueryClient,
  StoryLink,
  StoryNavigation,
  storyAuthClient,
  storySession,
  withStoryQuery,
  withVerificationEmail,
} from '../stories/support/story-fixtures';

const authenticationViews = [
  'signIn',
  'signUp',
  'forgotPassword',
  'resetLinkSent',
  'resetPassword',
  'verifyEmail',
  'callback',
  'error',
  'signOut',
] as const satisfies readonly AuthView[];

type AuthenticationProps = { view: (typeof authenticationViews)[number] };

const previewOrigin = 'https://storybook.invalid';

function AuthenticationScreen({ view }: AuthenticationProps) {
  const [queryClient] = useState(() => createStoryQueryClient(null));
  const [path, setPath] = useState(`/auth/${viewPaths.auth[view]}`);

  const navigate = useCallback<NavigateFn>(
    ({ to }) => {
      const destination = new URL(to, previewOrigin);
      if (destination.origin !== previewOrigin) return;
      if (destination.pathname.startsWith('/settings/')) {
        queryClient.setQueryData(authQueryKeys.session, storySession);
      } else if (!destination.pathname.startsWith('/auth/')) {
        return;
      }
      setPath(destination.pathname);
    },
    [queryClient],
  );

  const isSettings = path.startsWith('/settings/');

  return (
    <StoryNavigation value={navigate}>
      <AuthProvider
        authClient={storyAuthClient}
        Link={StoryLink}
        navigate={navigate}
        queryClient={queryClient}
        redirectTo="/settings/account"
        socialProviders={['github', 'google']}
      >
        <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground sm:p-8">
          {isSettings ? (
            <Settings className="max-w-3xl" path={path.slice('/settings/'.length)} />
          ) : (
            <Auth key={path} path={path.slice('/auth/'.length)} />
          )}
        </main>
        <Toaster />
      </AuthProvider>
    </StoryNavigation>
  );
}

const meta = {
  title: 'Narys/Screens/Better Auth/Authentication',
  component: AuthenticationScreen,
  tags: ['narys-catalog'],
  argTypes: { view: { control: 'select', options: authenticationViews } },
  parameters: { layout: 'fullscreen' },
  render: ({ view }) => <AuthenticationScreen key={view} view={view} />,
} satisfies Meta<typeof AuthenticationScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignIn: Story = { args: { view: 'signIn' } };
export const SignUp: Story = { args: { view: 'signUp' } };
export const ForgotPassword: Story = { args: { view: 'forgotPassword' } };
export const ResetLinkSent: Story = { args: { view: 'resetLinkSent' } };
export const ResetPassword: Story = {
  args: { view: 'resetPassword' },
  beforeEach: withStoryQuery({ token: 'storybook-reset' }),
};
export const VerifyEmail: Story = {
  args: { view: 'verifyEmail' },
  beforeEach: withVerificationEmail,
};
export const Callback: Story = { args: { view: 'callback' } };
export const AuthError: Story = { args: { view: 'error' } };
export const SignOut: Story = { args: { view: 'signOut' } };

export const NavigateToSignUp: Story = {
  args: { view: 'signIn' },
  tags: ['!dev'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('link', { name: /sign up/i }));
    await expect(canvas.getByRole('textbox', { name: 'Name' })).toBeVisible();
  },
};
