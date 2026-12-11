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
import { WorkspaceProjectionProvider, type ComparisonSide } from './workspace-provider';

export interface CanonicalWorkspaceProps {
  readonly workspaceId: string;
  readonly repository: string;
  readonly branch: string | undefined;
  readonly configured: boolean;
  readonly canConfigure: boolean;
  readonly scopedProjection?: boolean;
  readonly signedIn?: boolean;
}

/** Connects the shared projection canvas to the current workspace session. */
export function CanonicalWorkspace({
  workspaceId,
  repository,
  branch,
  configured,
  canConfigure,
  scopedProjection = false,
  signedIn = true,
  setupClient,
  onConfigured,
}: CanonicalWorkspaceProps &
  WorkspaceSetupNavigation & { readonly setupClient: Pick<WorkspaceSetup, 'submit'> }) {
  const provider = useMemo(
    () => new WorkspaceProjectionProvider(workspaceId, undefined, scopedProjection),
    [workspaceId, scopedProjection],
  );
  const [selection, setSelection] = useState<{
    readonly snapshotId: string;
    readonly pair?: { readonly id: string; readonly side: ComparisonSide };
  }>();
  const snapshotId = selection?.snapshotId;
  const [heldPairId, setHeldPairId] = useState<string>();
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const initial = useQuery({
    queryKey: [
      'canonical-workspace',
      workspaceId,
      snapshotId ?? 'active',
      scopedProjection,
      selection?.pair?.id,
      selection?.pair?.side,
    ],
    enabled: configured,
    queryFn: ({ signal }) => provider.initial(signal, snapshotId, selection?.pair),
    refetchInterval: (query) =>
      (snapshotId === undefined || selection?.pair !== undefined) && !query.state.error
        ? query.state.data === null
          ? 3_000
          : 15_000
        : false,
    retry: false,
  });
  const architecture = useQuery({
    queryKey: ['architecture-comparison', workspaceId, heldPairId],
    enabled: scopedProjection && initial.data != null,
    queryFn: ({ signal }) => provider.architectureComparison(signal, heldPairId),
    placeholderData: (previous) => (previous?.pairId === heldPairId ? previous : undefined),
    refetchInterval: 15_000,
    retry: false,
  });
  const comparisons = useQuery({
    queryKey: ['canonical-comparisons', workspaceId],
    enabled: initial.data != null && (!scopedProjection || architecture.data === null),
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
  const comparisonSide = selection?.pair;
  const location = useMemo(
    () =>
      scene == null
        ? undefined
        : {
            label: repository,
            request: scene.request,
            sceneId: scene.sceneId,
            ...(comparisonSide === undefined ? {} : { comparison: comparisonSide }),
          },
    [repository, scene, comparisonSide],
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
                  else {
                    setSelection(undefined);
                    setHeldPairId(undefined);
                  }
                }}
              >
                {snapshotId === undefined ? 'Retry' : 'Open active map'}
              </Button>
            )}
            <GitHubSessionAction signedIn={signedIn} />
          </>
        }
      />
    );
  }
  const exact = architecture.data ?? undefined;
  const comparison = exact ?? (heldPairId === undefined ? comparisons.data?.[0] : undefined);
  return (
    <IntlProvider locale="en" defaultLocale="en" messages={messages.en}>
      <WorkspaceCanvas
        key={`${location.request.scope.snapshotId}/${comparisonSide?.id ?? ''}/${comparisonSide?.side ?? ''}`}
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
                ...(selection?.pair === undefined ? {} : { selectedSide: selection.pair.side }),
                open: comparisonOpen,
                ...(exact === undefined ? {} : { architecture: exact }),
                onToggle: (open) => {
                  setComparisonOpen(open);
                  if (open && exact !== undefined) setHeldPairId(exact.pairId);
                  if (!open && selection === undefined) setHeldPairId(undefined);
                },
                onSelect: (next, side) => {
                  if (next === undefined) {
                    setSelection(undefined);
                    setHeldPairId(undefined);
                    return;
                  }
                  const pair =
                    exact === undefined || side === undefined
                      ? undefined
                      : {
                          id: exact.pairId,
                          side,
                        };
                  if (pair !== undefined) setHeldPairId(pair.id);
                  setSelection({ snapshotId: next, ...(pair === undefined ? {} : { pair }) });
                },
              }
        }
        sessionAction={<GitHubSessionAction signedIn={signedIn} />}
      />
    </IntlProvider>
  );
}
