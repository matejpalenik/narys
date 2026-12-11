'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ReactFlowInstance } from '@xyflow/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  Crosshair,
  ListTree,
  Minus,
  Moon,
  Plus,
  Sun,
} from 'lucide-react';
import { Button } from '../repository-canvas/narys-repository/Primitives/Button';
import { Toolbar, ToolbarButton } from '../repository-canvas/narys-repository/Primitives/Toolbar';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '../repository-canvas/narys-repository/Primitives/Collapsible';
import { Input } from '../repository-canvas/narys-repository/Primitives/Input';
import {
  edgeEndpoints,
  type ProjectionScene,
  type ProjectionProvider,
  type SceneAction,
  type SceneLocation,
  type Selection,
} from './contracts';
import { ProjectionGraph } from './graph';
import { ScopeReadNotice, type ScopeReadNoticeProps } from './ScopeReadNotice';
import { Inspector, type InspectionContext } from './inspector';
import { edgePresentation, humanize, nodePresentation } from './presentation';
import type { CanvasEdge, CanvasNode } from './react-flow-adapter';
import { useProjectionSession } from './session';
import './projection-canvas.css';

export interface ProjectionThemeControl {
  readonly value: 'light' | 'dark';
  readonly onChange: (value: 'light' | 'dark') => void;
}

interface CanvasProps {
  readonly projectLabel: string;
  readonly provider: ProjectionProvider;
  readonly initial: SceneLocation;
  readonly icons: Readonly<Record<string, string>>;
  readonly shortcuts?: readonly SceneAction[];
  readonly inspection?: (context: InspectionContext) => ReactNode;
  readonly initialTheme?: 'light' | 'dark';
  readonly themeControl?: ProjectionThemeControl | undefined;
  readonly extraControls?: ReactNode;
}

function readBoundPortLabel(scene: Extract<ProjectionScene, { kind: 'graph' }>, nodeId: string) {
  return scene.nodes.find(({ id }) => id === nodeId)?.label ?? 'Unknown placement';
}

function MapList({
  scene,
  select,
  open,
  actions,
  continuation,
}: {
  readonly scene: ProjectionScene;
  readonly select: (selection: Selection) => void;
  readonly open: (action: SceneAction) => void;
  readonly actions: readonly SceneAction[];
  readonly continuation?: (() => void) | undefined;
}) {
  const [query, setQuery] = useState('');
  const entries = useMemo(() => {
    if (scene.kind === 'member-list')
      return scene.page.entries.map((member) => ({
        kind: 'member' as const,
        id: member.recordId,
        label: member.label,
        type: humanize(member.recordKind),
      }));
    const ports = new Map(scene.ports.map((port) => [port.id, port]));
    return [
      ...scene.nodes.map((node) => ({
        kind: 'node' as const,
        id: node.id,
        label: node.label,
        type: nodePresentation(node).label,
      })),
      ...scene.edges.map((edge) => {
        const { source, target } = edgeEndpoints(edge, ports);
        return {
          kind: 'edge' as const,
          id: edge.id,
          label: `${edgePresentation(edge).name}: ${readBoundPortLabel(scene, source)} → ${readBoundPortLabel(scene, target)}`,
          type: 'Relationship',
        };
      }),
      ...scene.ports.map((port) => {
        const edge = scene.edges.find(
          (item) => item.kind === 'control-flow' && item.transitionId === port.transitionId,
        );
        return {
          kind: 'port' as const,
          id: port.id,
          label: `${port.direction === 'in' ? 'Incoming' : 'Outgoing'} · ${readBoundPortLabel(scene, port.nodeId)}${edge ? ` · ${edgePresentation(edge).name}` : ''}`,
          type: 'Semantic port',
        };
      }),
    ];
  }, [scene]);
  const filtered = entries.filter((entry) =>
    `${entry.type} ${entry.label}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section
      className="projection-map-list"
      aria-label={scene.kind === 'graph' ? 'Map outline' : 'Scope members'}
    >
      <div className="projection-list-heading">
        <h2>{scene.kind === 'graph' ? 'Map outline' : 'Scope members'}</h2>
        {scene.kind === 'member-list' && (
          <p>
            {scene.reason === 'budget'
              ? 'Graph exceeds its projection budget. Visual topology is omitted.'
              : scene.reason === 'unsupported-topology'
                ? 'This topology is unavailable as a graph.'
                : 'Membership view'}{' '}
            {scene.page.entries.length} of {scene.page.totalKnown} known members.
          </p>
        )}
        <Input
          value={query}
          onValueChange={setQuery}
          aria-label="Filter map items"
          placeholder="Filter map items"
        />
      </div>
      {filtered.length === 0 && (
        <p className="projection-list-empty">
          {query ? 'No matching items.' : 'This scope has no represented members.'}
        </p>
      )}
      <ul>
        {filtered.map((entry) => (
          <li key={`${entry.kind}:${entry.id}`}>
            <Button
              variant="ghost"
              className="projection-list-item"
              onClick={() => select({ kind: entry.kind, id: entry.id })}
              data-selection-id={entry.id}
            >
              <span>{entry.label}</span>
              <small>{entry.type}</small>
            </Button>
            {actions
              .filter(
                ({ selection }) => selection?.id === entry.id && selection.kind === entry.kind,
              )
              .filter(({ requiresChoice }) => !requiresChoice)
              .map((action) => (
                <Button
                  key={action.label}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={action.label}
                  onClick={() => open(action)}
                >
                  <ArrowUpRight aria-hidden="true" />
                </Button>
              ))}
          </li>
        ))}
      </ul>
      {continuation !== undefined && (
        <Button variant="outline" size="sm" onClick={continuation}>
          Next page
        </Button>
      )}
    </section>
  );
}

const legend = [
  ['neutral', 'solid', 'Normal flow'],
  ['invocation', 'dashed', 'Invocation'],
  ['invocation', 'dotted', 'Dependency'],
  ['data', 'dash-dot', 'Implementation'],
  ['data', 'solid', 'Data effect'],
  ['repeat', 'dash-dot', 'Event or transfer'],
  ['exception', 'dashed', 'Exception'],
  ['success', 'solid', 'Return'],
] as const;

export function ProjectionCanvas({
  projectLabel,
  provider,
  initial,
  icons,
  shortcuts = [],
  inspection,
  initialTheme = 'light',
  themeControl,
  extraControls,
}: CanvasProps) {
  const session = useProjectionSession(provider, initial);
  const instance = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(null);
  const fitCanvas = useRef<(() => void) | null>(null);
  const scopeHeading = useRef<HTMLHeadingElement>(null);
  const focusOnCommit = useRef<'scope' | 'selection' | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const recoveryOpener = useRef<HTMLElement | null>(null);
  const continuationTrigger = useRef<HTMLElement | null>(null);
  const workspace = useRef<HTMLElement>(null);
  const [outlinedRevision, setOutlinedRevision] = useState<number>();
  const [localTheme, setLocalTheme] = useState(initialTheme);
  const theme = themeControl?.value ?? localTheme;
  const setTheme = themeControl?.onChange ?? setLocalTheme;
  const [zoom, setZoom] = useState(1);
  const { current, revision, recovery } = session;
  const outline = outlinedRevision === revision;
  const activeSelection = current?.selection;
  const scene = current?.scene;
  const continuation = scene === undefined ? undefined : provider.continuation?.(scene);
  const actions = useMemo(() => (scene ? provider.actions(scene) : []), [provider, scene]);
  const nodeActions = useMemo(
    () =>
      new Map(
        actions.flatMap((action) =>
          action.selection?.kind === 'node' && !action.requiresChoice
            ? [[action.selection.id, action]]
            : [],
        ),
      ),
    [actions],
  );

  useEffect(() => {
    if (revision === 0 || !focusOnCommit.current) return;
    const selection = activeSelection;
    const element =
      focusOnCommit.current === 'selection' && selection
        ? workspace.current?.querySelector<HTMLElement>(
            `[data-selection-id="${CSS.escape(selection.id)}"], [data-flow-step="${CSS.escape(selection.id)}"]`,
          )
        : undefined;
    (element ?? scopeHeading.current)?.focus({ preventScroll: true });
    focusOnCommit.current = null;
  }, [revision, activeSelection]);

  useEffect(() => {
    if (recovery !== null) focusOnCommit.current = null;
  }, [recovery]);

  useEffect(() => {
    if (session.pending) return;
    const continuedFrom = continuationTrigger.current;
    continuationTrigger.current = null;
    if (continuedFrom !== null) {
      if (continuedFrom.isConnected || document.activeElement !== document.body) return;
      const opener = recoveryOpener.current;
      const target =
        opener?.isConnected && workspace.current?.contains(opener) ? opener : scopeHeading.current;
      target?.focus({ preventScroll: true });
      return;
    }
    if (recovery?.problem.result?.continuation !== undefined && !recovery.resolved) {
      const focused = document.activeElement;
      recoveryOpener.current =
        focused instanceof HTMLElement && workspace.current?.contains(focused) ? focused : null;
    }
  }, [recovery, session.pending]);

  let recoveryAction: ScopeReadNoticeProps['action'];
  if (recovery?.problem.state === 'context-refused' && current !== null) {
    recoveryAction = {
      label: 'Return to open context',
      disabled: recovery.resolved,
      run: session.returnToOpenContext,
    };
  }
  const partial = recovery?.problem.result;
  if (recovery !== null && partial?.continuation !== undefined) {
    const request = { ...partial.request, continuation: partial.continuation };
    recoveryAction = {
      label: 'Continue reading',
      disabled: session.pending || recovery.resolved,
      run: () => {
        const focused = document.activeElement;
        continuationTrigger.current =
          focused instanceof HTMLElement && workspace.current?.contains(focused) ? focused : null;
        void session.run({
          kind: 'continue',
          destination: { label: recovery.problem.destination.label, request },
        });
      },
    };
  }

  function open(action: SceneAction) {
    if (action.targetSelection) {
      if (action.recordSelectionHistory) focusOnCommit.current = 'selection';
      select(action.targetSelection, action.recordSelectionHistory);
      return;
    }
    if (action.treatment !== 'inline') {
      focusOnCommit.current = 'scope';
    }
    void session.run({ kind: 'open', action });
  }

  function select(selection: Selection | null, recordHistory = false) {
    if (selection && document.activeElement instanceof HTMLElement)
      trigger.current = document.activeElement;
    session.select(selection, recordHistory);
  }

  function close() {
    session.select(null);
    const target = trigger.current;
    if (target?.isConnected && workspace.current?.contains(target))
      target.focus({ preventScroll: true });
    else scopeHeading.current?.focus({ preventScroll: true });
  }

  const coverage = scene?.coverage.filter(({ status }) => status !== 'complete') ?? [];
  const omissions = scene?.disclosures ?? [];
  const knownOmissions = scene?.flowInventory?.omitted;
  const omittedCount =
    knownOmissions?.kind === 'manifest' ? knownOmissions.count : knownOmissions?.ids.length;
  const selectedActions = current?.selection
    ? actions.filter(
        ({ selection }) =>
          selection?.id === current.selection?.id && selection?.kind === current.selection?.kind,
      )
    : [];
  const label = current?.location.label ?? initial.label;

  return (
    <main
      className="narys projection-workspace"
      data-schematic
      data-direction={theme}
      data-theme={theme}
      data-look={theme === 'light' ? 'carbon' : 'graphite'}
      ref={workspace}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && current?.selection) close();
      }}
    >
      <header className="projection-header">
        <div className="projection-brand">
          <span className="projection-brand-mark" aria-hidden="true">
            N
          </span>
          <strong>Narys</strong>
        </div>
        <div className="projection-project">{projectLabel}</div>
        <span className="projection-source-status">
          {scene ? humanize(scene.sourceStatus) + ' snapshot' : 'Projection'}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        >
          {theme === 'light' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
        </Button>
      </header>
      <div className="projection-scope">
        <Toolbar aria-label="Scope navigation">
          <ToolbarButton
            aria-label="Back"
            title="Back"
            disabled={!session.previous.length}
            onClick={() => {
              focusOnCommit.current = 'selection';
              void session.run({ kind: 'back' });
            }}
          >
            <ArrowLeft aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            aria-label="Forward"
            title="Forward"
            disabled={!session.next.length}
            onClick={() => {
              focusOnCommit.current = 'selection';
              void session.run({ kind: 'forward' });
            }}
          >
            <ArrowRight aria-hidden="true" />
          </ToolbarButton>
        </Toolbar>
        <div className="projection-scope-copy">
          <nav aria-label="Breadcrumbs">
            <ol>
              {session.previous
                .filter((frame, index) => index === 0 || index === session.previous.length - 1)
                .filter((frame) => frame.location.label !== label)
                .map((frame, index) => (
                  <li key={`${frame.scene.sceneId}:${index}`}>{frame.location.label}</li>
                ))}
              <li aria-current="location">{label}</li>
            </ol>
          </nav>
          <h1 ref={scopeHeading} tabIndex={-1}>
            {label}
          </h1>
        </div>
        <div className="projection-scope-actions">
          {actions
            .filter(({ selection }) => !selection)
            .map((action) => (
              <Button key={action.label} variant="outline" size="sm" onClick={() => open(action)}>
                {action.label}
              </Button>
            ))}
          {scene?.sceneId === initial.sceneId &&
            shortcuts.map((action) => (
              <Button key={action.label} variant="outline" size="sm" onClick={() => open(action)}>
                {action.label}
                <ArrowUpRight aria-hidden="true" />
              </Button>
            ))}
          {extraControls}
        </div>
      </div>
      <div className="projection-stage">
        <div className="projection-map">
          <div className="projection-map-header">
            <div className="projection-map-mode">
              {scene && (
                <>
                  <strong>{humanize(scene.request.mode)}</strong>
                  <span>
                    {humanize(scene.request.detail)} · {humanize(scene.request.scope.perspective)}
                  </span>
                </>
              )}
            </div>
            {scene?.kind === 'graph' && (
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={outline}
                onClick={() => setOutlinedRevision(outline ? undefined : revision)}
              >
                <ListTree aria-hidden="true" />
                {outline ? 'Show graph' : 'Map outline'}
              </Button>
            )}
          </div>
          <div className="projection-map-content">
            {current?.graph && scene?.kind === 'graph' && scene.nodes.length > 0 && (
              <div className="projection-graph expandable-workflow-stage" hidden={outline}>
                <ProjectionGraph
                  key={session.revision}
                  scene={scene}
                  graph={current.graph}
                  selection={current.selection}
                  start={current.viewport}
                  offsets={current.offsets}
                  onOffsets={session.recordOffsets}
                  context={{ select, open, actions: nodeActions, icons }}
                  onReady={(value, fit) => {
                    instance.current = value;
                    fitCanvas.current = fit;
                    setZoom(value.getZoom());
                  }}
                  onMove={(value) => {
                    session.recordViewport(value);
                    setZoom(value.zoom);
                  }}
                />
              </div>
            )}
            {recovery && (
              <div className="projection-scope-result">
                <ScopeReadNotice
                  scopeLabel={recovery.problem.destination.label}
                  state={recovery.resolved ? 'available' : recovery.problem.state}
                  entries={partial?.entries ?? []}
                  {...(recoveryAction === undefined ? {} : { action: recoveryAction })}
                />
              </div>
            )}
            {scene && (scene.kind === 'member-list' || outline) && (
              <MapList
                key={revision}
                scene={scene}
                select={select}
                open={open}
                actions={actions}
                continuation={
                  continuation === undefined
                    ? undefined
                    : () => {
                        open({
                          label: 'Next page',
                          destination: {
                            ...continuation,
                            label: current?.location.label ?? continuation.label,
                          },
                        });
                      }
                }
              />
            )}
            {scene?.kind === 'graph' && scene.nodes.length === 0 && !outline && (
              <p className="projection-empty">This scope has no visual components.</p>
            )}
            {session.pending && recovery === null && (
              <div className="projection-notice" role="status">
                Loading projection…{' '}
                <Button variant="ghost" size="sm" onClick={session.cancel}>
                  Cancel
                </Button>
              </div>
            )}
            {session.error && (
              <div className="projection-notice" role="alert">
                <span>{session.error}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void session.retry();
                  }}
                >
                  Retry
                </Button>
              </div>
            )}
            {!session.pending && !scene && !session.error && recovery === null && (
              <div className="projection-notice">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void session.retry();
                  }}
                >
                  Load projection
                </Button>
              </div>
            )}
            {scene?.kind === 'graph' && !outline && scene.nodes.length > 0 && (
              <>
                <Toolbar className="projection-zoom" aria-label="Canvas viewport">
                  <ToolbarButton
                    aria-label="Zoom out"
                    title="Zoom out"
                    onClick={() => {
                      void instance.current?.zoomOut();
                    }}
                  >
                    <Minus aria-hidden="true" />
                  </ToolbarButton>
                  <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
                  <ToolbarButton
                    aria-label="Zoom in"
                    title="Zoom in"
                    onClick={() => {
                      void instance.current?.zoomIn();
                    }}
                  >
                    <Plus aria-hidden="true" />
                  </ToolbarButton>
                  <ToolbarButton
                    aria-label="Fit canvas"
                    title="Fit canvas"
                    onClick={() => {
                      fitCanvas.current?.();
                    }}
                  >
                    <Crosshair aria-hidden="true" />
                  </ToolbarButton>
                </Toolbar>
                <Collapsible className="projection-legend">
                  <CollapsibleTrigger variant="ghost" size="sm">
                    <BookOpen aria-hidden="true" />
                    Legend
                    <ChevronDown aria-hidden="true" />
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <ul>
                      {legend.map(([tone, pattern, text]) => (
                        <li key={text}>
                          <span data-tone={tone} data-pattern={pattern} aria-hidden="true" />
                          {text}
                        </li>
                      ))}
                    </ul>
                  </CollapsiblePanel>
                </Collapsible>
              </>
            )}
          </div>
          <footer className="projection-footer">
            <span>
              {scene?.kind === 'graph'
                ? `${scene.nodes.length} placements · ${scene.edges.length} relationships`
                : scene?.kind === 'member-list'
                  ? `${scene.page.totalKnown} known members`
                  : ''}
            </span>
            {(coverage.length > 0 || omissions.length > 0) && (
              <Collapsible>
                <CollapsibleTrigger variant="ghost" size="xs">
                  {coverage.some(({ status }) => status === 'partial')
                    ? 'Partial analysis'
                    : 'Coverage details'}
                  <ChevronDown aria-hidden="true" />
                </CollapsibleTrigger>
                <CollapsiblePanel className="projection-coverage">
                  <ul>
                    {[
                      ...new Set(
                        coverage.map(
                          ({ analysis, status }) => `${humanize(analysis)} · ${humanize(status)}`,
                        ),
                      ),
                    ].map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                    {[...new Set(omissions.map(({ reason }) => reason))].map((reason) => (
                      <li key={reason}>{humanize(reason)}</li>
                    ))}
                    {!!omittedCount && (
                      <li>{omittedCount} known transitions omitted from this view</li>
                    )}
                  </ul>
                </CollapsiblePanel>
              </Collapsible>
            )}
          </footer>
        </div>
        {scene && current?.selection && (
          <Inspector
            scene={scene}
            selection={current.selection}
            actions={selectedActions}
            open={open}
            close={close}
          >
            {inspection?.({
              scene,
              selection: current.selection,
              section: current.section,
              onSection: session.section,
            })}
          </Inspector>
        )}
      </div>
    </main>
  );
}
