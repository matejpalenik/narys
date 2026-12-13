'use client';

import { createAuthClient } from 'better-auth/react';
import { useState } from 'react';
import { WorkspaceShell } from '@narys/ui/components/workspace-shell';

const authClient = createAuthClient();

export function SessionShell({ signedIn }: { readonly signedIn: boolean }) {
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

  return (
    <WorkspaceShell
      signedIn={signedIn}
      pending={pending}
      failure={failed}
      onSessionAction={() => void submit()}
    />
  );
}
