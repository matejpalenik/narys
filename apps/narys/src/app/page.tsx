import { headers } from 'next/headers';
import { WorkspaceEntry } from '@narys/ui/legacy/workspace/workspace-entry';
import { GitHubSessionAction } from '@narys/ui/legacy/workspace/github-session-action';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { CanonicalWorkspaceScreen, RepositoryPickerScreen } from './workspace-screens';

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
    if (
      services.workspaceId !== undefined &&
      services.repositoryId !== undefined &&
      services.targetSaved &&
      services.canonicalReads.scopedStructureEnabled
    ) {
      const eligibility = await services.publication.authorize(
        services.workspaceId,
        services.repositoryId,
        new AbortController().signal,
      );
      if (eligibility.kind === 'public')
        return (
          <CanonicalWorkspaceScreen
            workspaceId={services.workspaceId}
            repository={services.repositoryId}
            branch={services.branch}
            configured
            canConfigure={false}
            scopedProjection
            signedIn={false}
          />
        );
      if (eligibility.kind === 'unavailable')
        return (
          <WorkspaceEntry
            message="The published workspace is temporarily unavailable."
            action={<GitHubSessionAction />}
          />
        );
    }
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
    return (await services.access.canSelectRepository(workspaceId, services.session.sessionId)) ? (
      <RepositoryPickerScreen workspaceId={workspaceId} />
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
    <CanonicalWorkspaceScreen
      workspaceId={workspaceId}
      repository={services.repositoryId}
      branch={services.branch}
      configured={services.targetSaved}
      canConfigure={permission.grant.role === 'maintainer'}
      scopedProjection={services.canonicalReads.scopedStructureEnabled}
    />
  );
}
