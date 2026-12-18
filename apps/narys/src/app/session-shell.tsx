'use client';

import { createAuthClient } from 'better-auth/react';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import type { WorkspaceEntry } from './workspace';
import { WorkspaceShell } from '@narys/ui/components/workspace-shell';

const darkTheme = '(prefers-color-scheme: dark)';
function subscribeTheme(notify: () => void) {
  const media = window.matchMedia(darkTheme);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

const Workspace = dynamic(() => import('./workspace').then((m) => m.Workspace));

const authClient = createAuthClient();

export function SessionShell({
  signedIn,
  entry,
}: {
  readonly signedIn: boolean;
  readonly entry?: WorkspaceEntry | undefined;
}) {
  const dark = useSyncExternalStore(
    subscribeTheme,
    () => window.matchMedia(darkTheme).matches,
    () => false,
  );
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    return () => document.documentElement.classList.remove('dark');
  }, [dark]);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  async function submit(): Promise<void> {
    setPending(true);
    setFailed(false);
    try {
      const result = signedIn
        ? await authClient.signOut({ disableRedirect: true })
        : await authClient.signIn.social({ provider: 'github', callbackURL: '/' });
      if (result.error) setFailed(true);
      else if (signedIn) window.location.replace('/');
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  const props = { signedIn, pending, failure: failed, onSessionAction: () => void submit() };
  return signedIn && entry ? (
    <Workspace
      key={entry.workspaceId}
      entry={entry}
      session={props}
      colorScheme={dark ? 'dark' : 'light'}
    />
  ) : (
    <WorkspaceShell {...props} />
  );
}
