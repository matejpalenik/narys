'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { WorkspaceApi } from '@/feature/architecture/browser/workspace-api';
import {
  AnalysisStatus,
  RepositorySetup,
  type SetupTarget,
} from '@narys/ui/components/repository-setup';
import {
  WorkspaceShell,
  SessionAction,
  type WorkspaceShellProps,
} from '@narys/ui/components/workspace-shell';
import {
  ArchitectureOverviewCanvas,
  type ReadOverview,
} from '@narys/ui/components/architecture-overview';
import type { OverviewPage } from '@narys/projection/overview-model';

export type WorkspaceEntry = {
  readonly workspaceId: string;
  readonly target: SetupTarget | { readonly kind: 'saved'; readonly revision: string | undefined };
};

export function Workspace({
  entry,
  session,
  colorScheme,
}: {
  colorScheme: 'light' | 'dark';
  entry: WorkspaceEntry;
  session: WorkspaceShellProps;
}) {
  const source = useMemo(() => new WorkspaceApi(entry.workspaceId), [entry.workspaceId]);
  const [target, setTarget] = useState(entry.target);
  return target.kind === 'saved' ? (
    <PublishedMap
      source={source}
      session={session}
      revision={target.revision}
      colorScheme={colorScheme}
    />
  ) : (
    <WorkspaceShell {...session}>
      <RepositorySetup
        target={target}
        source={source}
        onAccepted={(revision) => setTarget({ kind: 'saved', revision })}
      />
    </WorkspaceShell>
  );
}

function PublishedMap({
  source,
  session,
  revision,
  colorScheme,
}: {
  colorScheme: 'light' | 'dark';
  source: WorkspaceApi;
  session: WorkspaceShellProps;
  revision: string | undefined;
}) {
  const [state, setState] = useState<
    OverviewPage | 'loading' | 'pending' | 'failed' | 'unavailable'
  >('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let delay = 2000;
    async function check() {
      try {
        const result = await source.open(signal);
        if (signal.aborted) return;
        setState(result);
        if (result === 'pending') {
          timer = window.setTimeout(() => void check(), delay);
          delay = Math.min(delay * 2, 15000);
        }
      } catch {
        if (!signal.aborted) setState('unavailable');
      }
    }
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [source, attempt]);
  const read = useCallback<ReadOverview>(
    async (request, signal) => {
      if (request.snapshotId) return source.read(request, signal);
      if (typeof state === 'string') throw Error('Missing initial page');
      return state;
    },
    [state, source],
  );
  if (typeof state === 'string')
    return (
      <WorkspaceShell {...session}>
        <AnalysisStatus
          state={state}
          retry={() => setAttempt((a) => a + 1)}
          {...(state === 'pending' && revision && { revision })}
        />
      </WorkspaceShell>
    );
  return (
    <main className="flex h-dvh flex-col">
      {session.failure && (
        <p role="alert" className="p-3 text-sm text-destructive">
          Could not sign out. Try again.
        </p>
      )}
      <ArchitectureOverviewCanvas
        read={read}
        colorScheme={colorScheme}
        actions={<SessionAction {...session} />}
      />
    </main>
  );
}
