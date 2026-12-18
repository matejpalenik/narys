'use client';

import { Alert, AlertDescription, AlertTitle } from '#components/alert';
import { Button } from '#components/button';
import type { ReactNode } from 'react';

export type WorkspaceShellProps = {
  signedIn: boolean;
  pending?: boolean;
  failure?: boolean;
  onSessionAction: () => void;
  children?: ReactNode;
};

export function SessionAction({ signedIn, pending = false, onSessionAction }: WorkspaceShellProps) {
  return (
    <Button
      variant={signedIn ? 'outline' : 'default'}
      disabled={pending}
      aria-busy={pending}
      onClick={onSessionAction}
    >
      {signedIn ? 'Sign out' : 'Sign in with GitHub'}
    </Button>
  );
}

export function WorkspaceShell({
  signedIn,
  pending = false,
  failure = false,
  onSessionAction,
  children,
}: WorkspaceShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <h1 className="text-sm font-semibold">Narys</h1>
        <SessionAction signedIn={signedIn} pending={pending} onSessionAction={onSessionAction} />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6 font-sans">
        {children ?? (
          <div className="grid gap-1">
            <h2 className="text-base font-semibold">Architecture workspace</h2>
            <p className="text-sm text-muted-foreground">
              {signedIn
                ? 'Your workspace is unavailable. Check your access and try again.'
                : 'Sign in with GitHub to open your repository map.'}
            </p>
          </div>
        )}
        {failure && (
          <Alert variant="destructive">
            <AlertTitle>{signedIn ? 'Could not sign out' : 'Could not sign in'}</AlertTitle>
            <AlertDescription>Try again or check the authentication settings.</AlertDescription>
          </Alert>
        )}
      </main>
    </div>
  );
}
