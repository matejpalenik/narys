'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { RepositoryAnalysisView } from '../view-contract';
import type { ReadRepositoryFiles } from './code-map';
import { GitHubSessionAction } from './github-session-action';
import { RepositoryOnboarding } from './repository-onboarding';
import { WorkspaceEntry } from './workspace-entry';
import { WorkspaceReadDenied, WorkspaceViewClient } from './workspace-view-client';

/** Binds the approved onboarding surface to current authorized workspace reads and actions. */
export function RepositoryOnboardingWorkspace({
  workspaceId,
  repository,
  branch,
  canConfigure,
  initialView,
}: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly branch: string;
  readonly canConfigure: boolean;
  readonly initialView?: RepositoryAnalysisView | undefined;
}) {
  const client = useQueryClient();
  const key = ['repository-onboarding', workspaceId, repository] as const;
  const summary = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      (
        await WorkspaceViewClient.read(
          workspaceId,
          new URLSearchParams({ kind: 'summary' }),
          signal,
        )
      ).repositoryAnalysis ?? null,
    initialData: initialView ?? null,
    refetchInterval: 3000,
    retry: false,
  });
  const setup = useMutation({
    mutationFn: () => WorkspaceViewClient.setupRepository(workspaceId, branch),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const readFiles = useCallback<ReadRepositoryFiles>(
    async ({ commit, parent, cursor, search, signal }) => {
      const params = new URLSearchParams({ kind: 'files', commit });
      if (parent) params.set('parent', parent);
      if (cursor) params.set('cursor', cursor);
      if (search) params.set('search', search);
      const result = await WorkspaceViewClient.read(workspaceId, params, signal);
      if (
        result.files === undefined ||
        result.repositoryAnalysis?.commit !== commit ||
        new URL(result.repositoryAnalysis.sourceUrl).pathname.toLowerCase() !==
          '/' + repository.toLowerCase()
      )
        throw new WorkspaceReadDenied();
      return result.files;
    },
    [repository, workspaceId],
  );

  if (summary.isError)
    return (
      <WorkspaceEntry
        message="Workspace access is unavailable."
        action={<GitHubSessionAction signedIn />}
      />
    );
  const message =
    setup.isError || setup.data === 'temporarily-unavailable'
      ? 'Repository setup is temporarily unavailable. Try again.'
      : setup.data === 'invalid-branch' || setup.data === 'configuration-conflict'
        ? 'The configured branch cannot be accepted for this workspace.'
        : setup.data === 'denied'
          ? 'Workspace access is unavailable.'
          : undefined;
  return (
    <RepositoryOnboarding
      repository={repository}
      branch={branch}
      analysis={summary.data ?? undefined}
      readFiles={readFiles}
      onConfirm={canConfigure ? () => setup.mutate() : undefined}
      confirming={setup.isPending}
      message={message}
      sessionAction={<GitHubSessionAction signedIn />}
    />
  );
}
