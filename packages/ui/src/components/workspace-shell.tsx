'use client';

import { Alert, AlertDescription, AlertTitle } from '#components/alert';
import { Button } from '#components/button';

type WorkspaceShellProps = {
  signedIn: boolean;
  pending?: boolean;
  failure?: boolean;
  onSessionAction: () => void;
};

export function WorkspaceShell({
  signedIn,
  pending = false,
  failure = false,
  onSessionAction,
}: WorkspaceShellProps) {
  return (
    <div className="app-shell-theme flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <h1 className="text-sm font-semibold">Narys</h1>
        <Button
          className="font-sans"
          variant={signedIn ? 'outline' : 'default'}
          disabled={pending}
          aria-busy={pending}
          onClick={onSessionAction}
        >
          {signedIn ? 'Sign out' : 'Sign in with GitHub'}
        </Button>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6 font-sans">
        <div className="grid gap-1">
          <h2 className="text-base font-semibold">Architecture workspace</h2>
          <p className="text-sm text-muted-foreground">The canvas is under development.</p>
        </div>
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
