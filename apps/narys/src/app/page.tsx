import { headers } from 'next/headers';
import { GitHubSignIn } from '@/feature/architecture/ui/github-sign-in';
import { ArchitectureWorkspace } from '@/feature/architecture/ui';
import type { WorkspaceMapView } from '@/feature/architecture/view-contract';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const unavailable: WorkspaceMapView = { status: 'unavailable' };

/** Loads a private starting map only after Better Auth and repository access checks. */
export default async function HomePage() {
  const requestHeaders = new Headers(await headers());
  let services;
  try {
    services = await createWorkspaceRequestServices(requestHeaders);
  } catch {
    return (
      <main className="mx-auto mt-20 max-w-lg border border-[#c6c6c6] bg-white p-8">
        <h1 className="mb-6 text-3xl font-semibold">Narys</h1>
        <p>Workspace setup is unavailable. Check the server configuration.</p>
        <GitHubSignIn />
      </main>
    );
  }

  if (services.session === undefined) {
    return (
      <main className="mx-auto mt-20 max-w-lg border border-[#c6c6c6] bg-white p-8">
        <h1 className="mb-6 text-3xl font-semibold">Narys</h1>
        <p className="mb-6">Sign in with GitHub to open your private architecture workspace.</p>
        <GitHubSignIn />
      </main>
    );
  }

  const workspaceId = services.workspaceId;
  if (workspaceId === undefined || services.repositoryId === undefined) {
    return (
      <main className="mx-auto mt-20 max-w-lg border border-[#c6c6c6] bg-white p-8">
        <h1 className="mb-6 text-3xl font-semibold">Narys</h1>
        <p>Workspace setup is unavailable. Check the server configuration.</p>
        <GitHubSignIn />
      </main>
    );
  }

  const result = await services.queries.read({
    sessionId: services.session.sessionId,
    workspaceId,
    repositoryId: services.repositoryId,
    query: { kind: 'summary' },
  });
  const permission = await services.access.authorize({
    sessionId: services.session.sessionId,
    workspaceId,
    repositoryId: services.repositoryId,
    permission: 'configure',
    signal: new AbortController().signal,
  });
  const canConfigure = permission.kind === 'allow' && permission.grant.role === 'maintainer';
  return (
    <ArchitectureWorkspace
      workspaceId={workspaceId}
      initialView={result.kind === 'workspace' ? result.map : unavailable}
      canConfigure={canConfigure}
    />
  );
}
