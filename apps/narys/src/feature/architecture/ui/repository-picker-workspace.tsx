'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { RepositorySetupSelection } from '../repository-selection-contract';
import { GitHubSessionAction } from './github-session-action';
import { RepositorySelection } from './repository-selection';
import { WorkspaceViewClient } from './workspace-view-client';

/** Connects the picker to the current workspace's protected GitHub and setup endpoints. */
export function RepositoryPickerWorkspace({ workspaceId }: { readonly workspaceId: string }) {
  const router = useRouter();
  const [repositoryId, setRepositoryId] = useState('');
  const [branchChoice, setBranchChoice] = useState<string>();
  const repositoriesQuery = useQuery({
    queryKey: ['setup-repositories', workspaceId],
    queryFn: ({ signal }) => WorkspaceViewClient.repositories(workspaceId, signal),
    retry: false,
  });
  const repositories = repositoriesQuery.isError ? undefined : repositoriesQuery.data;
  const repository = repositories?.find((choice) => choice.repositoryId === repositoryId);
  const branchesQuery = useQuery({
    queryKey: ['setup-branches', workspaceId, repository?.repositoryId],
    enabled: repository !== undefined,
    queryFn: ({ signal }) => WorkspaceViewClient.branches(workspaceId, repositoryId, signal),
    retry: false,
  });
  const branches =
    repository === undefined || branchesQuery.isError ? undefined : branchesQuery.data;
  const branch = branchChoice ?? repository?.defaultBranch ?? '';
  const setup = useMutation({
    mutationFn: (selection: RepositorySetupSelection) =>
      WorkspaceViewClient.setUpSelection(workspaceId, selection),
    onSuccess: (result) => {
      if (
        result === 'queued' ||
        result === 'already-configured' ||
        result === 'configuration-conflict'
      )
        router.refresh();
    },
  });
  const confirming =
    setup.isPending || setup.data === 'queued' || setup.data === 'already-configured';
  const message =
    setup.data === 'denied'
      ? 'This repository is no longer available for setup. Refresh repositories and try again.'
      : setup.data === 'configuration-conflict'
        ? 'This workspace already has a repository and branch.'
        : setup.isError ||
            setup.data === 'invalid-branch' ||
            setup.data === 'temporarily-unavailable'
          ? 'Couldn’t confirm the repository and branch. Refresh repositories and try again.'
          : undefined;

  function chooseRepository(id: string) {
    setRepositoryId(id);
    setBranchChoice(undefined);
    setup.reset();
  }

  return (
    <RepositorySelection
      repositories={repositories}
      repository={repository}
      branches={branches}
      branch={branch}
      chooseRepository={chooseRepository}
      chooseBranch={(value) => {
        setBranchChoice(value);
        setup.reset();
      }}
      confirm={() => {
        if (repository && branches?.includes(branch) && !confirming)
          setup.mutate({ repositoryId: repository.repositoryId, branch });
      }}
      confirming={confirming}
      retryRepositories={
        !confirming && (repositoriesQuery.isError || repositories?.length === 0 || message)
          ? () => {
              chooseRepository('');
              void repositoriesQuery.refetch();
            }
          : undefined
      }
      retryBranches={
        repository && branchesQuery.isError ? () => void branchesQuery.refetch() : undefined
      }
      message={message}
      sessionAction={<GitHubSessionAction signedIn />}
    />
  );
}
