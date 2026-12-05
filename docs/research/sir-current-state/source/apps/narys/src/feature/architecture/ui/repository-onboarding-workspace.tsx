'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  ReadComponentSearch,
  RepositoryAnalysisView,
  WorkspaceMapView,
  WorkspaceReadResult,
} from '../view-contract';
import type { ReadRepositoryFiles } from './code-map';
import type { ReadCoveragePaths } from './analysis-coverage';
import { GitHubSessionAction } from './github-session-action';
import { RepositoryFirstMap } from './repository-first-map';
import type { CanvasInspection } from './canvas-inspection';
import { WorkspaceEntry } from './workspace-entry';
import { WorkspaceReadDenied, WorkspaceViewClient } from './workspace-view-client';

/** Binds the approved onboarding surface to current authorized workspace reads and actions. */
export function RepositoryOnboardingWorkspace({
  workspaceId,
  repository,
  branch,
  canConfigure,
  initialView,
  initialMap,
}: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly branch: string;
  readonly canConfigure: boolean;
  readonly initialView?: RepositoryAnalysisView | undefined;
  readonly initialMap?: WorkspaceMapView;
}) {
  const client = useQueryClient();
  const key = ['repository-onboarding', workspaceId, repository] as const;
  const summary = useQuery<WorkspaceReadResult>({
    queryKey: key,
    queryFn: ({ signal }) =>
      WorkspaceViewClient.read(workspaceId, new URLSearchParams({ kind: 'summary' }), signal),
    initialData: {
      map: initialMap ?? { status: 'unavailable' },
      ...(initialView ? { repositoryAnalysis: initialView } : {}),
    },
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

  const readComponents = useCallback(
    async (
      publicationId: string,
      commit: string,
      scopeId: string,
      signal: AbortSignal,
      cursor?: string,
    ) => {
      const params = new URLSearchParams({ kind: 'components', publicationId, commit, scopeId });
      if (cursor) params.set('cursor', cursor);
      const result = await WorkspaceViewClient.read(workspaceId, params, signal);
      if (result.map.commit !== commit) throw new WorkspaceReadDenied();
      return result.map;
    },
    [workspaceId],
  );
  const readCoverage = useCallback<ReadCoveragePaths>(
    async (commit, groupId, signal, cursor) => {
      const params = new URLSearchParams({ kind: 'coverage-paths', commit, groupId });
      if (cursor) params.set('cursor', cursor);
      const { coveragePaths } = await WorkspaceViewClient.read(workspaceId, params, signal);
      if (coveragePaths?.commit !== commit || coveragePaths.groupId !== groupId)
        throw new WorkspaceReadDenied();
      return coveragePaths;
    },
    [workspaceId],
  );
  const readComponentSearch = useCallback<ReadComponentSearch>(
    async (publicationId, commit, search, signal, cursor) => {
      const params = new URLSearchParams({
        kind: 'component-search',
        publicationId,
        commit,
        search,
      });
      if (cursor) params.set('cursor', cursor);
      const { componentSearch } = await WorkspaceViewClient.read(workspaceId, params, signal);
      if (componentSearch?.publicationId !== publicationId || componentSearch.commit !== commit)
        throw new WorkspaceReadDenied();
      return componentSearch;
    },
    [workspaceId],
  );
  const readObservation = useCallback(
    async (
      publicationId: string,
      commit: string,
      selection: CanvasInspection,
      signal: AbortSignal,
    ) => {
      const result = await WorkspaceViewClient.read(
        workspaceId,
        new URLSearchParams({
          kind: 'observation',
          publicationId,
          commit,
          scopeId: selection.scopeId,
          claimId: selection.claimId,
        }),
        signal,
      );
      if (result.map.commit !== commit) throw new WorkspaceReadDenied();
      return result.observation;
    },
    [workspaceId],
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
    <RepositoryFirstMap
      repository={repository}
      branch={branch}
      analysis={summary.data?.repositoryAnalysis}
      summary={summary.data?.map}
      readComponents={readComponents}
      readComponentSearch={readComponentSearch}
      readObservation={readObservation}
      readFiles={readFiles}
      readCoverage={readCoverage}
      onConfirm={canConfigure ? () => setup.mutate() : undefined}
      confirming={setup.isPending}
      message={message}
      sessionAction={<GitHubSessionAction signedIn />}
    />
  );
}
