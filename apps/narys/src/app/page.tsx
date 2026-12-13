import { headers } from 'next/headers';
import { appAuth } from '@/feature/architecture/infrastructure/runtime/app-auth';
import { SessionShell } from './session-shell';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function HomePage() {
  const requestHeaders = await headers();
  let signedIn = false;
  if (requestHeaders.has('cookie')) {
    try {
      signedIn = Boolean(await appAuth().api.getSession({ headers: requestHeaders }));
    } catch {
      // Keep the public shell available while the session store is offline.
    }
  }
  return <SessionShell signedIn={signedIn} />;
}
