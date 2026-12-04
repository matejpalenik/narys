import { headers } from 'next/headers';
import { WorkspaceEntry } from '@/feature/architecture/ui/workspace-entry';
import { GitHubSessionAction } from '@/feature/architecture/ui/github-session-action';
import { ArchitectureWorkspace } from '@/feature/architecture/ui';
import { RepositoryOnboardingWorkspace } from '@/feature/architecture/ui/repository-onboarding-workspace';
import { RepositoryPickerWorkspace } from '@/feature/architecture/ui/repository-picker-workspace';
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
  const branch = services.branch;
  if (branch !== undefined) {
    if (result.kind !== 'workspace')
      return (
        <WorkspaceEntry
          message="Workspace access is unavailable."
          action={<GitHubSessionAction signedIn />}
        />
      );
    return (
      <RepositoryOnboardingWorkspace
        workspaceId={workspaceId}
        repository={services.repositoryId}
        branch={branch}
        canConfigure={canConfigure}
        initialView={result.repositoryAnalysis}
        initialMap={result.map}
      />
    );
  }
  return (
    <ArchitectureWorkspace
      workspaceId={workspaceId}
      repository={result.kind === 'workspace' ? services.repositoryId : undefined}
      initialView={result.kind === 'workspace' ? result.map : unavailable}
      canConfigure={canConfigure}
    />
  );
}
