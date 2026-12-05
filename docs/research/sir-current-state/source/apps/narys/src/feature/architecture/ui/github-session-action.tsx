'use client';

import { createAuthClient } from 'better-auth/react';
import { useState } from 'react';
import { GitHubSessionControl } from './workspace-entry';

const authClient = createAuthClient();

/** Supplies the session state established by the server. */
export interface GitHubSessionActionProps {
  readonly signedIn?: boolean;
  readonly onSignedOut?: () => void;
}

/** Starts GitHub OAuth or ends the current Narys session through Better Auth. */
export function GitHubSessionAction({ signedIn = false, onSignedOut }: GitHubSessionActionProps) {
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const failureMessage = signedIn
    ? 'Could not sign out. Try again.'
    : 'GitHub authentication could not be completed. Try again.';

  async function submit(): Promise<void> {
    setSubmitting(true);
    setError(undefined);

    try {
      const result = signedIn
        ? await authClient.signOut({ disableRedirect: true })
        : await authClient.signIn.social({ provider: 'github', callbackURL: '/' });
      if (result.error) {
        setError(failureMessage);
      } else if (signedIn) {
        onSignedOut?.();
        window.location.replace('/');
      }
    } catch {
      setError(failureMessage);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GitHubSessionControl
      signedIn={signedIn}
      disabled={submitting}
      error={error}
      onAction={() => {
        void submit();
      }}
    />
  );
}
