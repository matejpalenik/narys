import { headers } from 'next/headers';
import { WorkspaceEntry } from '@/feature/architecture/ui/workspace-entry';
import { GitHubSessionAction } from '@/feature/architecture/ui/github-session-action';
import { CanonicalWorkspace } from '@/feature/architecture/ui/projection-canvas/CanonicalWorkspace';
import { RepositoryPickerWorkspace } from '@/feature/architecture/ui/repository-picker-workspace';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Opens the private canonical workspace after Better Auth and repository access checks. */
export default async function HomePage() {
  const requestHeaders = new Headers(await headers());
  let services;
  try {
    services = await createWorkspaceRequestServices(requestHeaders);
  } catch {
    return (
      <WorkspaceEntry
        message="Workspace setup is unavailable. Check the server configuration."
        action={<GitHubSessionAction />}
      />
    );
  }

  if (services.session === undefined) {
    return (
      <WorkspaceEntry
        message="Sign in with GitHub to open your private architecture workspace."
        action={<GitHubSessionAction />}
      />
    );
  }

  const workspaceId = services.workspaceId;
  if (
    workspaceId !== undefined &&
    services.usesRepositoryPicker &&
    !services.targetSaved &&
    services.installationId !== undefined
  ) {
    return services.access.canSelectRepository(workspaceId, services.session.sessionId) ? (
      <RepositoryPickerWorkspace workspaceId={workspaceId} />
    ) : (
      <WorkspaceEntry
        message="Workspace access is unavailable."
        action={<GitHubSessionAction signedIn />}
      />
    );
  }
  if (workspaceId === undefined || services.repositoryId === undefined) {
    return (
      <WorkspaceEntry
        message="Workspace setup is unavailable. Check the server configuration."
        action={<GitHubSessionAction signedIn />}
      />
    );
  }

  const permission = await services.access.authorize({
    sessionId: services.session.sessionId,
    workspaceId,
    repositoryId: services.repositoryId,
    permission: 'read',
    signal: new AbortController().signal,
  });
  if (permission.kind !== 'allow')
    return (
      <WorkspaceEntry
        message="Workspace access is unavailable."
        action={<GitHubSessionAction signedIn />}
      />
    );
  return (
    <CanonicalWorkspace
      workspaceId={workspaceId}
      repository={services.repositoryId}
      branch={services.branch}
      configured={services.targetSaved}
      canConfigure={permission.grant.role === 'maintainer'}
    />
  );
}
