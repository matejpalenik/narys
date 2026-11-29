'use client';

import { GitBranch, History, Lock } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Badge } from '../../../ui/primitives/badge';
import { Input } from '../../../ui/primitives/input';
import { Button } from '../../../ui/primitives/button';
import { NativeSelect, NativeSelectOption } from '../../../ui/primitives/native-select';
import {
  WorkspaceObservationStatus,
  type ObservationView,
  type WorkspaceMapView,
  type WorkspaceProgress,
} from '../view-contract';
import { WorkspaceProjectBar } from './workspace-project-bar';
import { WorkspaceNotice } from './workspace-entry';
import { ArchitectureCanvas, type CanvasFraming } from './canvas';
import type { CanvasInspection, InspectClaim } from './canvas-inspection';
import { ArchitectureInspector } from './inspector';
import { MapObservationMark } from './map-observation-mark';
import {
  ComparisonActions,
  RecentMergesPanel,
  MergeProgress,
  type WorkspaceMerges,
} from './recent-merges';
import './workspace.css';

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
  readonly progress?: WorkspaceProgress | undefined;
  readonly currentRevision?: string | undefined;
  readonly merges?: WorkspaceMerges | undefined;
}

function configureArea(event: FormEvent<HTMLFormElement>, setup: WorkspaceSetup): void {
  event.preventDefault();
  const input = new FormData(event.currentTarget).get('path');
  if (typeof input === 'string' && input.trim()) setup.onSubmit(input.trim());
}

function mapControl(container: HTMLDivElement | null, id: string): HTMLElement | undefined {
  return Array.from(container?.querySelectorAll<HTMLElement>('[data-map-control]') ?? []).find(
    (element) => element.dataset.mapControl === id,
  );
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
  progress,
  currentRevision,
  merges,
}: WorkspaceSurfaceProps) {
  const inspecting = inspection !== undefined;
  const panelOpen = merges?.open === true;
  const overlay = inspecting || panelOpen;
  const panelId = useId();
  const recentMergesOpener = useRef<HTMLButtonElement>(null);
  const returnToRecentMerges = useRef(false);
  const canvasShell = useRef<HTMLDivElement>(null);
  const canvasFraming = useRef<CanvasFraming>(null);
  const comparison = merges?.selection?.comparison;
  const side = merges?.selection?.side;
  const primaryNodes = useMemo(
    () => (comparison && side ? ComparisonActions.primaryNodes(map, comparison, side) : []),
    [comparison, map, side],
  );
  const frameTargets = useCallback(
    (id: string) => {
      canvasFraming.current?.fitTargets(primaryNodes.length > 0 ? primaryNodes : [id]);
    },
    [primaryNodes],
  );
  const canvasTitle = useRef<HTMLDivElement>(null);
  const measureTitleBottom = useCallback(
    () => canvasTitle.current?.getBoundingClientRect().bottom,
    [],
  );
  const guidedFocus = useRef<CanvasInspection>(null);
  const [priorScope, setPriorScope] = useState<string>();
  const returnToScope = useRef<string>(undefined);
  const guidedOpener = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (panelOpen || !returnToRecentMerges.current) return;
    returnToRecentMerges.current = false;
    recentMergesOpener.current?.focus({ preventScroll: true });
  }, [panelOpen]);
  useLayoutEffect(() => {
    if (returnToScope.current === scopeId && map.status === 'published') {
      const origin = guidedOpener.current?.isConnected
        ? guidedOpener.current
        : canvasShell.current?.querySelector<HTMLElement>('[data-review-action="explore"]');
      origin?.focus({ preventScroll: true });
      guidedOpener.current = null;
      returnToScope.current = undefined;
    }
    const target = guidedFocus.current;
    if (!target || target.scopeId !== scopeId || map.status !== 'published') return;
    const frame = requestAnimationFrame(() => {
      frameTargets(target.id);
      mapControl(canvasShell.current, target.id)?.focus({ preventScroll: true });
      guidedFocus.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [frameTargets, map.status, scopeId]);
  const opener = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const openerElement = returnFocus.current;
    if (inspecting || !openerElement || map.status !== 'published') return;
    returnFocus.current = null;
    const controlId = openerElement.dataset.mapControl;
    const shell = canvasShell.current;
    if (controlId === undefined || shell === null) {
      if (openerElement.isConnected) openerElement.focus({ preventScroll: true });
      return;
    }

    const restore = () => mapControl(shell, controlId)?.focus({ preventScroll: true });
    // React Flow may replace a relationship button after restoring the graph selection.
    const observer = new MutationObserver(() => {
      if (document.activeElement === document.body) restore();
    });
    const listeners = new AbortController();
    const stop = () => {
      observer.disconnect();
      listeners.abort();
    };
    observer.observe(shell, { childList: true, subtree: true });
    restore();
    document.addEventListener(
      'focusin',
      (event) => {
        if (event.target !== mapControl(shell, controlId)) stop();
      },
      { signal: listeners.signal },
    );
    document.addEventListener('pointerdown', stop, { capture: true, signal: listeners.signal });
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Tab') stop();
      },
      { signal: listeners.signal },
    );
    return stop;
  }, [inspecting, map.commit, map.status, scopeId]);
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
  function explore(value: CanvasInspection, element: HTMLElement): void {
    if (value.scopeId === scopeId) {
      frameTargets(value.id);
      mapControl(canvasShell.current, value.id)?.focus({ preventScroll: true });
      return;
    }
    guidedFocus.current = value;
    guidedOpener.current = element;
    setPriorScope(scopeId);
    onScope(value.scopeId);
  }
  function restoreScope(): void {
    if (priorScope === undefined) return;
    returnToScope.current = priorScope;
    onScope(priorScope);
    setPriorScope(undefined);
  }
  function closeMerges(): void {
    setPriorScope(undefined);
    returnToRecentMerges.current = true;
    merges?.onClosePanel();
  }
  const visibleNodeIds = new Set(
    map.elements?.filter((element) => element.scopeId === scopeId).map(({ id }) => id),
  );
  const gaps =
    map.observations?.filter(
      (observation) =>
        observation.status !== WorkspaceObservationStatus.supported &&
        (observation.scopeId ?? scopeId) === scopeId &&
        (observation.subjectId === undefined || !visibleNodeIds.has(observation.subjectId)),
    ) ?? [];
  return (
    <main
      className="narys narys-workspace"
      data-direction="light"
      data-look="carbon"
      data-schematic="true"
      aria-label="Architecture Workspace"
      data-inspecting={overlay}
    >
      <WorkspaceProjectBar
        repository={repository}
        actions={
          <>
            <Badge className="narys-private" variant="outline">
              <Lock size={12} aria-hidden="true" />
              Private workspace
            </Badge>
            {merges && (
              <Button
                ref={recentMergesOpener}
                type="button"
                variant="outline"
                size="sm"
                className="narys-outline"
                aria-expanded={panelOpen}
                aria-controls={panelOpen ? panelId : undefined}
                onClick={panelOpen ? closeMerges : merges.onToggle}
              >
                <History size={15} aria-hidden="true" />
                Recent merges
              </Button>
            )}
            {sessionAction}
          </>
        }
      />
      <div className="narys-canvas-shell" ref={canvasShell}>
        {(map.status === 'published' || merges?.selection?.loading === true) && (
          <ArchitectureCanvas
            ref={canvasFraming}
            map={map}
            scopeId={scopeId}
            primaryNodes={primaryNodes}
            selectedId={selectedId}
            inspecting={overlay}
            measureTitleBottom={measureTitleBottom}
            comparisonId={merges?.selection?.id}
            changes={merges?.selection?.comparison?.changes}
            onInspect={inspect}
          />
        )}
        <div className="map-title narys-canvas-header" ref={canvasTitle}>
          <p className="scope-qualifier">Architecture Workspace</p>
          <h1>{map.path ?? 'Architecture'}</h1>
          {map.commit && (
            <p className="narys-revision">
              <GitBranch size={14} aria-hidden="true" />
              <span>Revision</span>
              <code title={map.commit}>{map.commit.slice(0, 12)}</code>
            </p>
          )}
          {merges && (
            <MergeProgress
              progress={progress}
              retainedRevision={currentRevision === map.commit ? undefined : currentRevision}
            />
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
          {priorScope !== undefined && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="narys-outline"
              onClick={restoreScope}
            >
              Return to {map.scopes?.find(({ id }) => id === priorScope)?.label ?? 'previous scope'}
            </Button>
          )}
          {gaps.length > 0 && (
            <div className="narys-gaps" aria-label="Unconfirmed observations">
              {gaps.map((gap) => (
                <MapObservationMark
                  key={gap.id}
                  observation={gap}
                  scopeId={scopeId}
                  selectedId={selectedId}
                  onInspect={inspect}
                />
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
          !merges?.selection &&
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
        {merges && panelOpen && (
          <div hidden={inspecting}>
            <RecentMergesPanel
              id={panelId}
              merges={{
                ...merges,
                onClosePanel: closeMerges,
                onCloseDetails: () => {
                  setPriorScope(undefined);
                  merges.onCloseDetails();
                },
              }}
              map={map}
              scopeId={scopeId}
              onInspect={inspect}
              onExplore={explore}
            />
          </div>
        )}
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
