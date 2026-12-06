import { authQueryKeys } from '@better-auth-ui/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { AuthProvider } from '../../registry/components/auth/auth-provider';
import { AuthRedirect } from '../../registry/components/auth/auth-redirect';
import { AuthCallback, AuthError } from '../../registry/components/auth/auth-result';
import {
  createStoryQueryClient,
  storyActions,
  storyAuthClient,
  StoryLink,
} from '../support/story-fixtures';

function RouteState({ children, pending = false }: { children: ReactNode; pending?: boolean }) {
  const [queryClient] = useState(() => {
    const client = createStoryQueryClient();
    if (pending) {
      client.removeQueries({ queryKey: authQueryKeys.session });
      client.setQueryDefaults(authQueryKeys.session, { enabled: false });
    }
    return client;
  });

  return (
    <AuthProvider
      authClient={storyAuthClient}
      Link={StoryLink}
      navigate={storyActions.navigate}
      queryClient={queryClient}
    >
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        {children}
      </main>
    </AuthProvider>
  );
}

const meta = {
  title: 'Narys/Primitives/Better Auth/Route states',
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Callback: Story = {
  render: () => (
    <RouteState>
      <AuthCallback />
    </RouteState>
  ),
};

export const AuthenticationError: Story = {
  render: () => (
    <RouteState>
      <AuthError />
    </RouteState>
  ),
};

export const RedirectPending: Story = {
  render: () => (
    <RouteState pending>
      <AuthRedirect />
    </RouteState>
  ),
};
