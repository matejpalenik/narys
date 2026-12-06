'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { IntlProvider } from 'react-intl';
import '@xyflow/react/dist/style.css';
import { Button } from '../../components/button';
import { GitHubSessionAction } from '../github-session-action';
import { WorkspaceEntry } from '../workspace-entry';
import type { WorkspaceSetup, WorkspaceSetupNavigation } from '../workspace-setup';
import { messages } from '../repository-canvas/narys-repository/messages';
import { WorkspaceCanvas } from './WorkspaceCanvas';
import { WorkspaceProjectionProvider } from './workspace-provider';

export interface CanonicalWorkspaceProps {
  readonly workspaceId: string;
  readonly repository: string;
  readonly branch: string | undefined;
  readonly configured: boolean;
  readonly canConfigure: boolean;
}

/** Connects the shared projection canvas to the current workspace session. */
export function CanonicalWorkspace({
  workspaceId,
  repository,
  branch,
  configured,
  canConfigure,
  setupClient,
  onConfigured,
}: CanonicalWorkspaceProps &
  WorkspaceSetupNavigation & { readonly setupClient: Pick<WorkspaceSetup, 'submit'> }) {
  const provider = useMemo(() => new WorkspaceProjectionProvider(workspaceId), [workspaceId]);
  const [snapshotId, setSnapshotId] = useState<string>();
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const initial = useQuery({
    queryKey: ['canonical-workspace', workspaceId, snapshotId ?? 'active'],
    enabled: configured,
    queryFn: ({ signal }) => provider.initial(signal, snapshotId),
    refetchInterval: (query) =>
      snapshotId === undefined && !query.state.error
        ? query.state.data === null
          ? 3_000
          : 15_000
        : false,
    retry: false,
  });
  const comparisons = useQuery({
    queryKey: ['canonical-comparisons', workspaceId],
    enabled: initial.data != null,
    queryFn: ({ signal }) => provider.comparisons(signal),
    refetchInterval: 15_000,
    retry: false,
  });
  const setup = useMutation({
    mutationFn: () =>
      setupClient.submit(workspaceId, branch === undefined ? { path: '.' } : { branch }),
    onSuccess: (outcome) => {
      if (outcome === 'queued' || outcome === 'already-configured') onConfigured();
    },
  });
  const scene = initial.data;
  const location = useMemo(
    () =>
      scene == null
        ? undefined
        : {
            label: repository,
            request: scene.request,
            sceneId: scene.sceneId,
          },
    [repository, scene],
  );
  if (!configured || location === undefined || initial.isError) {
    const message = !configured
      ? 'Confirm the repository to start analysis.'
      : initial.isError
        ? 'The workspace projection is unavailable.'
        : 'Waiting for the first admitted snapshot.';
    const failed =
      setup.isError ||
      (setup.data !== undefined && setup.data !== 'queued' && setup.data !== 'already-configured');
    return (
      <WorkspaceEntry
        message={message}
        action={
          <>
            {!configured && canConfigure && (
              <Button disabled={setup.isPending} onClick={() => setup.mutate()}>
                Analyze repository
              </Button>
            )}
            {failed && <p role="alert">Repository setup is unavailable.</p>}
            {(initial.isError || snapshotId !== undefined) && (
              <Button
                variant="outline"
                onClick={() => {
                  if (snapshotId === undefined) void initial.refetch();
                  else setSnapshotId(undefined);
                }}
              >
                {snapshotId === undefined ? 'Retry' : 'Open active map'}
              </Button>
            )}
            <GitHubSessionAction signedIn />
          </>
        }
      />
    );
  }
  const comparison = comparisons.data?.[0];
  return (
    <IntlProvider locale="en" defaultLocale="en" messages={messages.en}>
      <WorkspaceCanvas
        key={location.request.scope.snapshotId}
        initial={location}
        projectLabel={repository}
        provider={provider}
        comparison={
          comparison === undefined
            ? undefined
            : {
                baseline: comparison.baseline,
                target: comparison.target,
                selected: snapshotId,
                open: comparisonOpen,
                onToggle: setComparisonOpen,
                onSelect: setSnapshotId,
              }
        }
        sessionAction={<GitHubSessionAction signedIn />}
      />
    </IntlProvider>
  );
}
