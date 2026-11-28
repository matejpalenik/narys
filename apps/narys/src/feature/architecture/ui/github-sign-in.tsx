'use client';

import { createAuthClient } from 'better-auth/react';
import { useState } from 'react';
import { GitHubSessionControl } from './workspace-entry';

const authClient = createAuthClient();

/** Starts GitHub OAuth and shows the current starter session. */
export function GitHubSignIn() {
  const { data, isPending, error: sessionError } = authClient.useSession();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const signedIn = Boolean(data?.session);

  async function submit(): Promise<void> {
    setSubmitting(true);
    setError(undefined);

    try {
      const result = signedIn
        ? await authClient.signOut()
        : await authClient.signIn.social({ provider: 'github', callbackURL: '/' });
      if (result.error) {
        setError('GitHub authentication could not be completed. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GitHubSessionControl
      signedIn={signedIn}
      disabled={isPending || submitting}
      error={error ?? (sessionError ? 'Your session could not be checked. Try again.' : undefined)}
      onAction={() => {
        submit().catch(() => setError('GitHub authentication could not be completed. Try again.'));
      }}
    />
  );
}
