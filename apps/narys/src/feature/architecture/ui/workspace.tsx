'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleHelp, GitBranch, Lock } from 'lucide-react';
import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useLayoutEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { z } from 'zod';
import { Badge } from '../../../ui/primitives/badge';
import { Input } from '../../../ui/primitives/input';
import { NativeSelect, NativeSelectOption } from '../../../ui/primitives/native-select';
import { WorkspaceProjectBar } from './workspace-project-bar';
import { WorkspaceNotice } from './workspace-entry';
import { GitHubSessionAction } from './github-session-action';
import { Button } from '../../../ui/primitives/button';
import {
  ObservationViewSchema,
  WorkspaceElementKindSchema,
  type ObservationView,
  type WorkspaceMapView,
} from '../view-contract';
import { ArchitectureCanvas, type InspectClaim } from './canvas';
import { ArchitectureInspector } from './inspector';
import './workspace.css';

const evidenceStatus = z.enum(['supported', 'unconfirmed']);
const mapView = z.object({
  status: z.enum(['building', 'published', 'unavailable']),
  path: z.string().optional(),
  commit: z
    .string()
    .regex(/^[a-f0-9]{40}$/i)
    .optional(),
  scopes: z
    .array(z.object({ id: z.string(), parentId: z.string().nullable(), label: z.string() }))
    .optional(),
  elements: z
    .array(
      z.object({
        id: z.string(),
        scopeId: z.string(),
        name: z.string(),
        kind: WorkspaceElementKindSchema.optional(),
        evidenceClaimId: z.string(),
      }),
    )
    .optional(),
  relationships: z
    .array(
      z.object({
        id: z.string(),
        scopeId: z.string(),
        sourceElementId: z.string(),
        targetElementId: z.string(),
        kind: z.string(),
        evidenceClaimId: z.string(),
      }),
    )
    .optional(),
  observations: z.array(z.object({ id: z.string(), status: evidenceStatus })).optional(),
});
const setupResult = z.object({
  kind: z.enum([
    'queued',
    'already-configured',
    'invalid-path',
    'temporarily-unavailable',
    'denied',
  ]),
});
const workspaceResult = z.object({
  kind: z.literal('workspace'),
  map: mapView,
  observation: z
    .union([ObservationViewSchema, z.object({ kind: z.literal('unavailable') })])
    .optional(),
});
const unavailable: WorkspaceMapView = { status: 'unavailable' };
const navigation = {
  scope: parseAsString,
  claim: parseAsString,
  selection: parseAsString,
};

/** Describes the protected endpoints used by the browser. */
class WorkspaceViewClient {
  /** Requests and decodes a view scoped to the currently authorized workspace. */
  static async read(workspaceId: string, params: URLSearchParams, signal: AbortSignal) {
    const response = await fetch(
      '/api/workspaces/' + encodeURIComponent(workspaceId) + '/view?' + params.toString(),
      { cache: 'no-store', signal },
    );
    if (!response.ok) throw new Error('Workspace access or evidence is unavailable.');
    const raw: unknown = await response.json();
    const decoded = workspaceResult.parse(raw);
    const { status, path, commit, scopes, elements, relationships, observations } = decoded.map;
    const map: WorkspaceMapView = {
      status,
      ...(path === undefined ? {} : { path }),
      ...(commit === undefined ? {} : { commit }),
      ...(scopes === undefined ? {} : { scopes }),
      ...(elements === undefined ? {} : { elements }),
      ...(relationships === undefined ? {} : { relationships }),
      ...(observations === undefined ? {} : { observations }),
    };
    return { map, observation: decoded.observation };
  }

  /** Asks the server to configure the selected file or folder. */
  static async setup(workspaceId: string, path: string) {
    const response = await fetch('/api/workspaces/' + encodeURIComponent(workspaceId) + '/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
      cache: 'no-store',
    });
    const raw: unknown = await response.json();
    return setupResult.parse(raw).kind;
  }
}

/** Supplies a server-authorized starting snapshot and permission hint to the browser. */
export interface ArchitectureWorkspaceProps {
  readonly workspaceId: string;
  readonly repository?: string | undefined;
  readonly initialView: WorkspaceMapView;
  readonly canConfigure: boolean;
}

/** Captures a focused inspection independent of displayed map state. */
export interface WorkspaceInspectionView {
  readonly title: string;
  readonly revision: string;
  readonly loading: boolean;
  readonly observation?: ObservationView | undefined;
}

/** Describes setup form actions and observed outcomes. */
export interface WorkspaceSetup {
  readonly busy: boolean;
  readonly message: string | undefined;
  readonly onSubmit: (path: string) => void;
}

/** Supplies authorized data and event handlers to the production Canvas surface. */
export interface WorkspaceSurfaceProps {
  readonly map: WorkspaceMapView;
  readonly repository?: string | undefined;
  readonly sessionAction?: ReactNode;
  readonly scopeId: string;
  readonly selectedId: string | null;
  readonly onScope: (scope: string) => void;
  readonly onInspect: InspectClaim;
  readonly onDismiss: () => void;
  readonly inspection?: WorkspaceInspectionView | undefined;
  readonly setup?: WorkspaceSetup | undefined;
}

function configureArea(event: FormEvent<HTMLFormElement>, setup: WorkspaceSetup): void {
  event.preventDefault();
  const input = new FormData(event.currentTarget).get('path');
  if (typeof input === 'string' && input.trim()) setup.onSubmit(input.trim());
}

/** Composes the Canvas, configured revision, setup form, and contextual evidence inspector. */
export function WorkspaceSurface({
  map,
  repository,
  sessionAction,
  scopeId,
  selectedId,
  onScope,
  onInspect,
  onDismiss,
  inspection,
  setup,
}: WorkspaceSurfaceProps) {
  const inspecting = inspection !== undefined;
  const opener = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (inspecting) return;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [inspecting]);
  const inspect = useCallback<InspectClaim>(
    (value, element) => {
      opener.current = element;
      returnFocus.current = null;
      onInspect(value, element);
    },
    [onInspect],
  );
  function dismiss(): void {
    returnFocus.current = opener.current;
    onDismiss();
  }
  const gaps =
    map.observations?.filter((observation) => observation.status === 'unconfirmed') ?? [];
  return (
    <main
      className="narys narys-workspace"
      data-direction="light"
      data-look="carbon"
      data-schematic="true"
      aria-label="Architecture Workspace"
      data-inspecting={inspecting}
    >
      <WorkspaceProjectBar
        repository={repository}
        actions={
          <>
            <Badge className="narys-private" variant="outline">
              <Lock size={12} aria-hidden="true" />
              Private workspace
            </Badge>
            {sessionAction}
          </>
        }
      />
      <div className="narys-canvas-shell">
        {map.status === 'published' && (
          <ArchitectureCanvas
            map={map}
            scopeId={scopeId}
            selectedId={selectedId}
            inspecting={inspecting}
            onInspect={inspect}
          />
        )}
        <div className="map-title narys-canvas-header">
          <p className="scope-qualifier">Architecture Workspace</p>
          <h1>{map.path ?? 'Architecture'}</h1>
          {map.commit && (
            <p className="narys-revision">
              <GitBranch size={14} aria-hidden="true" />
              <span>Revision</span>
              <code title={map.commit}>{map.commit.slice(0, 12)}</code>
            </p>
          )}
          {(map.scopes?.length ?? 0) > 1 && (
            <label>
              Scope
              <NativeSelect
                value={scopeId}
                onChange={(event) => onScope(event.currentTarget.value)}
              >
                {map.scopes?.map((scope) => (
                  <NativeSelectOption key={scope.id} value={scope.id}>
                    {scope.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          )}
          {gaps.length > 0 && (
            <div className="narys-gaps" aria-label="Unconfirmed observations">
              {gaps.map((gap) => (
                <Button
                  key={gap.id}
                  type="button"
                  className="narys-outline"
                  data-kind="unconfirmed"
                  size="sm"
                  variant="outline"
                  aria-pressed={selectedId === 'observation:' + gap.id}
                  onClick={(event) =>
                    inspect(
                      {
                        id: 'observation:' + gap.id,
                        claimId: gap.id,
                        scopeId,
                        label: 'Unconfirmed observation',
                      },
                      event.currentTarget,
                    )
                  }
                >
                  <CircleHelp size={14} aria-hidden="true" />
                  Unconfirmed observation
                </Button>
              ))}
            </div>
          )}
        </div>
        {map.status === 'published' && (map.elements?.length ?? 0) === 0 && (
          <WorkspaceNotice title="No source-supported elements" status>
            <p>
              Open an unconfirmed observation to inspect what could not be established at this
              revision.
            </p>
          </WorkspaceNotice>
        )}
        {map.status === 'building' && (
          <WorkspaceNotice title="Building the starting map" status>
            <p>
              Narys is checking source at the selected revision. You can close this page and return
              when it’s ready.
            </p>
          </WorkspaceNotice>
        )}
        {map.status === 'unavailable' &&
          (setup ? (
            <WorkspaceNotice title="Set up the starting map">
              <p>Choose a file or folder in the connected repository.</p>
              <form onSubmit={(event) => configureArea(event, setup)}>
                <label htmlFor="narys-setup-path">Repository path</label>
                <Input
                  id="narys-setup-path"
                  name="path"
                  required
                  maxLength={240}
                  placeholder="src/"
                  autoComplete="off"
                />
                <Button type="submit" className="narys-primary" disabled={setup.busy}>
                  {setup.busy ? 'Starting…' : 'Generate starting map'}
                </Button>
                {setup.message && <p role="status">{setup.message}</p>}
              </form>
            </WorkspaceNotice>
          ) : (
            <WorkspaceNotice title="Architecture map unavailable" status>
              <p>Check your workspace access or return after a maintainer sets up an area.</p>
            </WorkspaceNotice>
          ))}
        {inspection && (
          <ArchitectureInspector
            key={inspection.revision + '/' + selectedId}
            {...inspection}
            onClose={dismiss}
          />
        )}
      </div>
    </main>
  );
}

/** Presents the private map and resolves each source disclosure at its selected revision. */
export function ArchitectureWorkspace({
  workspaceId,
  repository,
  initialView,
  canConfigure,
}: ArchitectureWorkspaceProps) {
  const [{ scope, claim, selection }, setNavigation] = useQueryStates(navigation, {
    history: 'push',
  });
  const queryClient = useQueryClient();
  const workspaceKey = ['architecture-workspace', workspaceId];
  const summary = useQuery({
    queryKey: workspaceKey,
    queryFn: async ({ signal }) =>
      (
        await WorkspaceViewClient.read(
          workspaceId,
          new URLSearchParams({ kind: 'summary' }),
          signal,
        )
      ).map,
    initialData: initialView,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 1_500 : 10_000),
  });
  const map = summary.isError ? unavailable : (summary.data ?? unavailable);
  const scopeId =
    map.scopes?.find((entry) => entry.id === scope)?.id ??
    map.scopes?.find((entry) => entry.parentId === null)?.id ??
    'root';
  const commit = map.status === 'published' ? map.commit : undefined;

  const evidenceQuery = useQuery({
    queryKey: [...workspaceKey, 'observation', commit, scopeId, claim],
    enabled: commit !== undefined && claim !== null,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    queryFn: async ({ signal }) => {
      if (commit === undefined || claim === null) return { kind: 'unavailable' } as const;
      const result = await WorkspaceViewClient.read(
        workspaceId,
        new URLSearchParams({ kind: 'observation', commit, scopeId, claimId: claim }),
        signal,
      );
      const observation = result.observation;
      if (
        !observation ||
        'kind' in observation ||
        observation.id !== claim ||
        observation.scopeId !== scopeId
      ) {
        return { kind: 'unavailable' } as const;
      }
      if (observation.evidence) {
        const { evidence } = observation;
        const url = new URL(evidence.url);
        if (
          evidence.workspaceId !== workspaceId ||
          evidence.scopeId !== scopeId ||
          evidence.claimId !== claim ||
          evidence.revision !== commit ||
          url.origin !== 'https://github.com' ||
          !url.pathname.includes('/blob/' + commit + '/')
        ) {
          return { kind: 'unavailable' } as const;
        }
      }
      return observation;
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
      void setNavigation({ scope: value.scopeId, claim: value.claimId, selection: value.id });
    },
    [setNavigation],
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

  return (
    <WorkspaceSurface
      repository={summary.isError ? undefined : repository}
      sessionAction={<GitHubSessionAction signedIn />}
      map={map}
      scopeId={scopeId}
      selectedId={selection}
      onScope={(id) => {
        void setNavigation({ scope: id, claim: null, selection: null });
      }}
      onInspect={inspect}
      onDismiss={() => {
        void setNavigation({ claim: null, selection: null });
      }}
      inspection={inspection}
      setup={
        !summary.isError && canConfigure && !map.path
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
