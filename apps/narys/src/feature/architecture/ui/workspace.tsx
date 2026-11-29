'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RevisionSide,
  type MergeListEntry,
  type WorkspaceMapView,
  type WorkspaceReadResult,
} from '../view-contract';
import type { InspectClaim } from './canvas-inspection';
import { GitHubSessionAction } from './github-session-action';
import { WorkspaceSurface } from './workspace-surface';
import { WorkspaceReadDenied, WorkspaceViewClient } from './workspace-view-client';

export { WorkspaceSurface, type WorkspaceSurfaceProps } from './workspace-surface';

const unavailable: WorkspaceMapView = { status: 'unavailable' };
const navigation = {
  scope: parseAsString,
  claim: parseAsString,
  selection: parseAsString,
  comparison: parseAsString,
  side: parseAsStringLiteral([RevisionSide.before, RevisionSide.after] as const),
  revision: parseAsString,
};

/** Supplies a server-authorized starting snapshot and permission hint to the browser. */
export interface ArchitectureWorkspaceProps {
  readonly workspaceId: string;
  readonly repository?: string | undefined;
  readonly initialView: WorkspaceMapView;
  readonly canConfigure: boolean;
}

/** Records a previously visited scope and selection while opening related evidence. */
interface WorkspaceReturnFrame {
  readonly scope: string | null;
  readonly selection: string | null;
}

/** Presents the private map and resolves each source disclosure at its selected revision. */
export function ArchitectureWorkspace({
  workspaceId,
  repository,
  initialView,
  canConfigure,
}: ArchitectureWorkspaceProps) {
  const [{ scope, claim, selection, comparison, side, revision }, setNavigation] = useQueryStates(
    navigation,
    { history: 'push' },
  );
  const [showMerges, setShowMerges] = useState(false);
  const [denied, setDenied] = useState(false);
  const summaryFrame = useRef<WorkspaceReturnFrame>(undefined);
  const inspectionFrame = useRef<WorkspaceReturnFrame>(undefined);
  const queryClient = useQueryClient();
  const workspaceKey = useMemo(() => ['architecture-workspace', workspaceId], [workspaceId]);
  const clearWorkspace = useCallback(() => {
    setDenied(true);
    void queryClient.cancelQueries({ queryKey: workspaceKey });
    queryClient.removeQueries({ queryKey: workspaceKey });
  }, [queryClient, workspaceKey]);
  const read = useCallback(
    async (params: URLSearchParams, signal: AbortSignal) => {
      try {
        return await WorkspaceViewClient.read(workspaceId, params, signal);
      } catch (error) {
        if (error instanceof WorkspaceReadDenied) clearWorkspace();
        throw error;
      }
    },
    [clearWorkspace, workspaceId],
  );

  const summary = useQuery<WorkspaceReadResult>({
    queryKey: [...workspaceKey, 'summary'],
    queryFn: ({ signal }) => read(new URLSearchParams({ kind: 'summary' }), signal),
    initialData: { map: initialView },
    enabled: !denied,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) =>
      query.state.data?.map.status === 'building' || query.state.data?.progress?.checking
        ? 1_500
        : 5_000,
  });
  const authorized = !denied && !summary.isError;
  const recent = summary.data?.recent ?? [];
  const selectedSide = side ?? RevisionSide.after;
  const listedComparison = recent.find((entry) => entry.id === comparison);
  const requestedScope = scope ?? listedComparison?.roots[selectedSide] ?? 'root';
  const comparisonQuery = useQuery({
    queryKey: [...workspaceKey, 'canvas', comparison, selectedSide, revision, requestedScope],
    enabled: authorized && comparison !== null,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    queryFn: async ({ signal }): Promise<WorkspaceReadResult> => {
      if (comparison === null) return { map: unavailable };
      const params = new URLSearchParams({
        kind: 'canvas',
        comparisonId: comparison,
        side: selectedSide,
        scopeId: requestedScope,
      });
      if (revision !== null) params.set('commit', revision);
      const result = await read(params, signal);
      const entry = result.comparison?.entry;
      if (
        !entry ||
        result.map.status !== 'published' ||
        entry.id !== comparison ||
        result.map.commit !== entry.revisions[selectedSide] ||
        (revision !== null && result.map.commit !== revision) ||
        !result.map.scopes?.some((item) => item.id === requestedScope)
      ) {
        return { map: unavailable };
      }
      return result;
    },
  });
  const compared = comparisonQuery.isError ? undefined : comparisonQuery.data;
  const comparisonAttribution = compared?.comparison?.entry.attribution.kind;
  const listedAttribution = listedComparison?.attribution.kind;
  const checkingMerges = summary.data?.progress?.checking === true;
  const refetchComparison = comparisonQuery.refetch;
  useEffect(() => {
    // Refresh the existing cache entry after the worker has checked the newly linked PR records.
    if (
      authorized &&
      comparisonAttribution === 'branch' &&
      listedAttribution === 'pull-request' &&
      !checkingMerges
    ) {
      void refetchComparison();
    }
  }, [authorized, checkingMerges, comparisonAttribution, listedAttribution, refetchComparison]);
  const map = authorized
    ? comparison === null
      ? (summary.data?.map ?? unavailable)
      : (compared?.map ?? unavailable)
    : unavailable;
  const scopeId =
    map.scopes?.find((entry) => entry.id === requestedScope)?.id ??
    map.scopes?.find((entry) => entry.parentId === null)?.id ??
    requestedScope;
  const commit = map.status === 'published' ? map.commit : undefined;
  const evidenceQuery = useQuery({
    queryKey: [...workspaceKey, 'observation', comparison, selectedSide, commit, scopeId, claim],
    enabled: authorized && commit !== undefined && claim !== null,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    queryFn: async ({ signal }) => {
      if (commit === undefined || claim === null) return { kind: 'unavailable' } as const;
      const params = new URLSearchParams({ kind: 'observation', commit, scopeId, claimId: claim });
      if (comparison !== null) {
        params.set('comparisonId', comparison);
        params.set('side', selectedSide);
      }
      return WorkspaceViewClient.observation(await read(params, signal), {
        workspaceId,
        repository,
        scopeId,
        commit,
        claimId: claim,
      });
    },
  });

  const setup = useMutation({
    mutationFn: (path: string) => WorkspaceViewClient.setup(workspaceId, path),
    onSuccess: async (result) => {
      if (result === 'queued' || result === 'already-configured' || result === 'denied') {
        await queryClient.invalidateQueries({ queryKey: workspaceKey });
      }
    },
  });
  const setupMessage =
    setup.isError || setup.data === 'temporarily-unavailable'
      ? 'The repository could not be checked. Try again.'
      : setup.data === 'invalid-path'
        ? 'Choose an existing file or a smaller folder in the tracked branch.'
        : setup.data === 'denied'
          ? 'Your current account cannot configure this workspace.'
          : undefined;
  const inspect = useCallback<InspectClaim>(
    (value) => {
      inspectionFrame.current = { scope, selection };
      void setNavigation({ scope: value.scopeId, claim: value.claimId, selection: value.id });
    },
    [scope, selection, setNavigation],
  );
  const inspection =
    commit && claim
      ? {
          title:
            evidenceQuery.data && 'title' in evidenceQuery.data
              ? evidenceQuery.data.title
              : 'Architecture observation',
          revision: commit,
          loading: evidenceQuery.isPending,
          observation: evidenceQuery.isError ? undefined : evidenceQuery.data,
        }
      : undefined;

  const comparisonEntry = compared?.comparison?.entry ?? listedComparison;

  function selectMerge(entry: MergeListEntry): void {
    if (comparison === null) summaryFrame.current = { scope, selection };
    setShowMerges(true);
    void setNavigation({
      comparison: entry.id,
      side: RevisionSide.after,
      revision: entry.revisions.after,
      scope: entry.roots.after,
      claim: null,
      selection: null,
    });
  }

  function changeSide(value: RevisionSide): void {
    if (!comparisonEntry || value === selectedSide) return;
    void setNavigation({
      side: value,
      revision: comparisonEntry.revisions[value],
      scope:
        scopeId === comparisonEntry.roots[selectedSide] ? comparisonEntry.roots[value] : scopeId,
      claim: null,
      selection: null,
    });
  }

  function closeComparison(keepList: boolean): void {
    setShowMerges(keepList);
    const frame = summaryFrame.current;
    summaryFrame.current = undefined;
    inspectionFrame.current = undefined;
    void setNavigation({
      comparison: null,
      side: null,
      revision: null,
      scope: frame?.scope ?? null,
      claim: null,
      selection: frame?.selection ?? null,
    });
  }

  function closeInspection(): void {
    const frame = inspectionFrame.current;
    inspectionFrame.current = undefined;
    void setNavigation({
      claim: null,
      selection: frame?.selection ?? null,
      scope: frame?.scope ?? scope,
    });
  }

  return (
    <WorkspaceSurface
      repository={authorized ? repository : undefined}
      sessionAction={<GitHubSessionAction signedIn onSignedOut={clearWorkspace} />}
      map={map}
      scopeId={scopeId}
      selectedId={selection}
      onScope={(id) => {
        void setNavigation({ scope: id, claim: null, selection: null });
      }}
      onInspect={inspect}
      onDismiss={closeInspection}
      inspection={inspection}
      progress={authorized ? summary.data?.progress : undefined}
      currentRevision={authorized ? summary.data?.map.commit : undefined}
      merges={
        authorized && summary.data?.map.path !== undefined
          ? {
              open: showMerges || comparison !== null,
              entries: recent,
              onToggle: () => {
                setShowMerges(true);
                if (claim !== null) void setNavigation({ claim: null, selection: null });
              },
              onSelect: selectMerge,
              onClosePanel: () => closeComparison(false),
              onCloseDetails: () => closeComparison(true),
              selection:
                comparison === null
                  ? undefined
                  : {
                      id: comparison,
                      side: selectedSide,
                      entry: comparisonEntry,
                      comparison: compared?.comparison,
                      loading: comparisonQuery.isPending,
                      onSideChange: changeSide,
                    },
            }
          : undefined
      }
      setup={
        authorized && canConfigure && comparison === null && !map.path
          ? {
              busy: setup.isPending,
              message: setupMessage,
              onSubmit: setup.mutate,
            }
          : undefined
      }
    />
  );
}
