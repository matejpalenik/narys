'use client';

import { useRepositoryIntl } from '../repository-intl';
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { ChevronRight } from 'lucide-react';
import type { Viewport } from '@xyflow/react';
import { Button } from '../Primitives/Button';
import { ExpandableCodeMap } from './ExpandableCodeMap';
import {
  layoutExpandableFlow,
  type ExpandableFlow,
  type ExpandableLayout,
  type ExpandableState,
} from '../../expandable-flow';
import { AlgorithmGraph } from './AlgorithmGraph';
import { CanvasNavigationActions, type CanvasActionButton } from './CanvasNavigationActions';
import { CanvasProjectBar, type CanvasSnapshot } from './CanvasProjectBar';
import { CanvasSourceInspector, type CanvasInspectorProps } from './CanvasSourceInspector';
import type { FlowChildPreview, FlowGraphPresentation, FlowViewportTarget } from './flow-types';
import { RepositoryDesignContext } from '../../repository-design-direction';
import { RepositoryDependencies } from '../../RepositoryDependencies';
import type { MergeReference } from '../../merge-reference';
import type { FlowState, FlowTransition } from '../../flow-diagram';
import type { RepositoryIndex } from './RepositoryFileIndex';
import type { RevisionSide } from '../../RevisionSwitch';
import type { InlineSourceNavigation } from '../../source-navigation';
import type { ComponentPathStep } from '../../../../view-contract';
import { WalkthroughNavigation } from '../../WalkthroughNavigation';
import {
  drawRelationships,
  type WorkflowRelationship,
  type WorkflowRelationships,
} from '../../workflow-relationships';
import '../../expandable-workflow.css';
import '../../zipline-workflow-relationships.css';
import '../Primitives/primitives.css';
import '../Primitives/carbon.css';

/** Provides asynchronous published data to the same canvas rendered in Storybook. */
export interface PublishedCanvasControls {
  readonly projectBar: ReactNode;
  readonly files: ReactNode;
  readonly initiallyFiles: boolean;
  readonly onFilesView: (files: boolean) => void;
  readonly search: ReactNode;
  readonly footer: ReactNode;
  readonly location: { readonly id: string } | undefined;
  readonly workspaceAnchor: string;
  readonly requestScope: (id: string) => void;
  readonly loadRelationshipDestination: (
    path: readonly ComponentPathStep[],
    signal: AbortSignal,
  ) => Promise<{ readonly id: string } | undefined>;
  readonly readEvidence: (
    id: string,
    signal: AbortSignal,
  ) => Promise<Pick<FlowState, 'detail' | 'sources'> | undefined>;
}

export interface WorkflowCanvasPresentation {
  readonly className: string;
  readonly graph: FlowGraphPresentation;
  readonly projectBar: ReactNode;
  readonly Inspector: ComponentType<CanvasInspectorProps>;
  readonly ActionButton: CanvasActionButton;
  readonly codeMapInitiallyOpen?: boolean | undefined;
}

interface ExpandableWorkflowCanvasProps {
  readonly merge?: MergeReference | undefined;
  readonly snapshot?: CanvasSnapshot | undefined;
  readonly title: string;
  readonly section: string;
  readonly summary?: Record<RevisionSide, string> | undefined;
  readonly hideHeading?: boolean | undefined;
  readonly projectActions?: ReactNode | undefined;
  readonly emptyState?: ReactNode | undefined;
  readonly workflow: (side: RevisionSide) => ExpandableFlow;
  readonly initiallyExpanded?: readonly string[] | undefined;
  readonly codeMap?: boolean | undefined;
  readonly nodeFocus?: boolean | undefined;
  readonly repositoryIndex?: RepositoryIndex | undefined;
  readonly handoffNavigation?: boolean | undefined;
  readonly canvasLayout?:
    | ((flow: ExpandableFlow, expanded: ReadonlySet<string>, title: string) => ExpandableLayout)
    | undefined;
  readonly keepOverviewOnComponentToggle?: boolean | undefined;
  readonly preserveViewportOnToggle?: boolean | undefined;
  readonly fitOverview?: boolean | undefined;
  readonly movableNodes?: boolean | undefined;
  readonly dragFromCard?: boolean | undefined;
  readonly sourceNavigation?: InlineSourceNavigation | undefined;
  readonly relationships?: WorkflowRelationships | undefined;
  readonly presentation?: WorkflowCanvasPresentation | undefined;
  readonly publication?: PublishedCanvasControls | undefined;
}

interface HandoffReturn {
  readonly side: RevisionSide;
  readonly expanded: ReadonlySet<string>;
  readonly selection: string | null;
  readonly location: string | null;
  readonly focus: string | null;
  readonly viewport: Viewport;
  readonly control: string;
  readonly label: string;
}

function pathToStep(states: readonly ExpandableState[], id: string): readonly ExpandableState[] {
  for (const state of states) {
    if (state.id === id) return [state];
    if (!state.body) continue;
    const path = pathToStep(state.body.states, id);
    if (path.length) return [state, ...path];
  }
  return [];
}

function collectHandoffs(flow: ExpandableFlow): readonly FlowTransition[] {
  const handoffs = flow.transitions.filter((edge) => edge.handoff);
  for (const state of flow.states) {
    if (state.body) handoffs.push(...collectHandoffs(state.body));
  }
  return handoffs;
}

export function ExpandableWorkflowCanvas({
  merge,
  snapshot,
  title,
  section,
  summary,
  hideHeading = false,
  projectActions,
  emptyState,
  workflow,
  initiallyExpanded,
  codeMap = false,
  nodeFocus = false,
  repositoryIndex,
  handoffNavigation = false,
  canvasLayout = layoutExpandableFlow,
  keepOverviewOnComponentToggle = false,
  preserveViewportOnToggle = false,
  fitOverview = false,
  movableNodes = false,
  dragFromCard,
  sourceNavigation,
  relationships,
  presentation,
  publication,
}: ExpandableWorkflowCanvasProps) {
  const { t } = useRepositoryIntl();
  const graphAnchor = useId();
  const direction = useContext(RepositoryDesignContext);
  const [side, setSide] = useState<RevisionSide>('after');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initiallyExpanded));
  const [selection, setSelection] = useState<string | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [viewportTarget, setViewportTarget] = useState<FlowViewportTarget>();
  const [returns, setReturns] = useState<readonly HandoffReturn[]>([]);
  const workspace = useRef<HTMLElement>(null);
  const appliedLocation = useRef<PublishedCanvasControls['location']>(undefined);
  const viewportReader = useRef<(() => Viewport) | null>(null);
  const registerViewportReader = useCallback((getViewport: () => Viewport) => {
    viewportReader.current = getViewport;
  }, []);
  const focusOnInspect = useRef(false);
  const inspectTrigger = useRef<HTMLElement | null>(null);
  const inspectFocusReturn = useRef<HTMLElement | null>(null);
  const handoffFocus = useRef<string | null>(null);
  const destinationRequest = useRef<AbortController | null>(null);
  const [destinationStatus, setDestinationStatus] = useState<{ id: string; label: string }>();
  useEffect(() => () => destinationRequest.current?.abort(), []);
  const flow = useMemo(() => workflow(side), [side, workflow]);
  const movableParents = useMemo(() => {
    if (!movableNodes) return undefined;
    const parents = new Map<string, string>();
    function index(states: readonly ExpandableState[], parent?: string) {
      for (const state of states) {
        if (parent) parents.set(state.id, parent);
        if (state.body) index(state.body.states, state.id);
      }
    }
    index(flow.states);
    return parents;
  }, [flow, movableNodes]);
  const handoffs = useMemo(
    () => (handoffNavigation ? collectHandoffs(flow) : []),
    [flow, handoffNavigation],
  );
  const { diagram, regions, controls } = useMemo(
    () => canvasLayout(flow, expanded, title),
    [canvasLayout, expanded, flow, title],
  );
  const graphDiagram = useMemo(
    () =>
      relationships?.mode === 'arrows' && sourceNavigation
        ? drawRelationships(diagram, relationships.items, sourceNavigation, Boolean(publication))
        : diagram,
    [diagram, relationships, sourceNavigation, publication],
  );
  const focused = focus && graphDiagram.states.some((state) => state.id === focus) ? focus : null;
  const relation = publication && relationships?.items.find((item) => item.id === selection);
  const relationshipIds =
    selection &&
    graphDiagram.transitions.find((edge) => edge.relationshipIds?.includes(selection))
      ?.relationshipIds;
  const evidence = useMemo(
    () =>
      diagram.states.find((state) => state.id === selection) ??
      (relation && {
        id: relation.id,
        kind: 'call' as const,
        title: `${relation.label} ${relation.destination}`,
        detail: '',
        sources: [],
        x: 0,
        y: 0,
      }),
    [diagram.states, relation, selection],
  );
  const readEvidence = publication?.readEvidence;
  const [inspection, setInspection] = useState<{
    id: string;
    value: Pick<FlowState, 'detail' | 'sources'> | undefined;
  }>();
  const activeInspection = inspection?.id === selection ? inspection : undefined;
  useEffect(() => {
    if (!selection || !readEvidence) return;
    const request = new AbortController();
    const receive = (value: Pick<FlowState, 'detail' | 'sources'> | undefined) => {
      if (!request.signal.aborted) setInspection({ id: selection, value });
    };
    void readEvidence(selection, request.signal).then(receive, () => receive(undefined));
    return () => request.abort();
  }, [selection, readEvidence]);
  const revision = merge?.commits[side] ?? snapshot?.revision;
  const path = location
    ? (sourceNavigation?.pathTo(location) ??
      (handoffNavigation ? pathToStep(flow.states, location) : []))
    : [];
  const displayedPath =
    sourceNavigation && path.length > 5 ? [...path.slice(0, 1), ...path.slice(-3)] : path;
  const owner = handoffNavigation ? path[0]?.kindLabel?.split(' · ')[0] : undefined;
  const nextHandoff = handoffs.find((edge) => path.some((step) => step.id === edge.from))?.handoff;
  const previous = returns.at(-1);
  const inspectedLinks =
    evidence && sourceNavigation
      ? (sourceNavigation.links.get(evidence.id) ??
        (sourceNavigation.fileTarget === 'component'
          ? []
          : evidence.sources.flatMap((source) => {
              const target = sourceNavigation.fileIds.get(source.path);
              return target && target !== evidence.id ? [{ target, label: source.path }] : [];
            })))
      : [];
  const markLocation = useCallback(
    (id: string, jump: boolean) => {
      setLocation(id);
      setViewportTarget(jump ? { id, keepZoom: Boolean(sourceNavigation) } : undefined);
    },
    [sourceNavigation],
  );
  const toggle = useCallback(
    (id: string, jump: boolean) => {
      if (!expanded.has(id)) publication?.requestScope(id);
      if (sourceNavigation && !jump && !preserveViewportOnToggle) {
        const position = diagram.states.find((state) => state.id === id);
        const viewport = viewportReader.current?.();
        setLocation(id);
        setViewportTarget(
          position && viewport
            ? { id, anchor: { x: position.x, y: position.y, viewport } }
            : undefined,
        );
      }
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      if (!codeMap) return;
      if (preserveViewportOnToggle) {
        markLocation(id, false);
        return;
      }
      if (sourceNavigation && !jump) return;
      const preferOverview =
        keepOverviewOnComponentToggle && flow.states.some((state) => state.id === id);
      if (preferOverview) {
        setLocation(id);
        setViewportTarget({ id, preferOverview: true });
      } else {
        markLocation(id, jump);
      }
    },
    [
      codeMap,
      diagram,
      expanded,
      flow.states,
      keepOverviewOnComponentToggle,
      markLocation,
      preserveViewportOnToggle,
      publication,
      sourceNavigation,
    ],
  );
  const drilldowns = useMemo(
    () =>
      new Map<string, FlowChildPreview>(
        controls.map((state) => [
          state.id,
          {
            id: state.id,
            label: state.title,
            expanded: expanded.has(state.id),
            onOpen: () =>
              toggle(state.id, !sourceNavigation && canvasLayout !== layoutExpandableFlow),
          },
        ]),
      ),
    [canvasLayout, controls, expanded, sourceNavigation, toggle],
  );

  useLayoutEffect(() => {
    if (focusOnInspect.current) {
      workspace.current?.querySelector<HTMLElement>('[data-workflow-inspector]')?.focus();
      focusOnInspect.current = false;
    }
    if (!evidence && inspectFocusReturn.current) {
      inspectFocusReturn.current.focus({ preventScroll: true });
      inspectFocusReturn.current = null;
    }
  }, [evidence]);

  useLayoutEffect(() => {
    const workspaceElement = workspace.current;
    const control = handoffFocus.current;
    if (!workspaceElement || !control) return;
    const restoreFocus = () => {
      const button = workspaceElement.querySelector<HTMLElement>(control);
      if (!button) return false;
      button.focus({ preventScroll: true });
      handoffFocus.current = null;
      return true;
    };
    const observer = new MutationObserver(() => {
      if (restoreFocus()) observer.disconnect();
    });
    // The graph can replace its edge label while applying the restored layout.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!restoreFocus()) observer.observe(workspaceElement, { childList: true, subtree: true });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [viewportTarget]);

  function locate(id: string) {
    setSelection(null);
    markLocation(id, true);
  }

  function clearFocus() {
    if (location === focus && selection === null) setLocation(null);
    setFocus(null);
    setViewportTarget(undefined);
  }

  function focusNode(id: string, target?: FlowViewportTarget) {
    if (focused === id) {
      clearFocus();
      return;
    }
    setFocus(id);
    setLocation(id);
    setSelection(null);
    setViewportTarget(target);
  }

  function returnToOverview() {
    setExpanded(new Set());
    setSelection(null);
    setLocation(null);
    setFocus(null);
    if (sourceNavigation) setReturns([]);
    setViewportTarget(sourceNavigation && !fitOverview ? { overview: true } : { fit: true });
  }

  function openSource(
    id: string,
    fromLink = false,
    control = `source-${id}`,
    label = path.at(-1)?.title ?? 'source',
  ) {
    const destination = sourceNavigation?.pathTo(id);
    if (!destination?.length) return;
    const viewport = viewportReader.current?.();
    for (const step of destination) if (step.body) publication?.requestScope(step.id);
    if (fromLink && viewport) {
      setReturns((current) => [
        ...current,
        {
          side,
          expanded,
          selection,
          location,
          focus,
          viewport,
          control,
          label,
        },
      ]);
    }
    setExpanded(
      (current) =>
        new Set([...current, ...destination.filter((step) => step.body).map((step) => step.id)]),
    );
    handoffFocus.current = `[data-flow-open="${CSS.escape(id + ':' + id)}"], [data-flow-step="${CSS.escape(id)}"]`;
    locate(id);
  }

  const publishedLocation = publication?.location;
  useEffect(() => {
    if (!publishedLocation || appliedLocation.current === publishedLocation) return;
    const target = sourceNavigation?.pathTo(publishedLocation.id);
    if (!target?.length) return;
    const frame = requestAnimationFrame(() => {
      appliedLocation.current = publishedLocation;
      setExpanded(
        (current) =>
          new Set([...current, ...target.filter((step) => step.body).map((step) => step.id)]),
      );
      setFocus(publishedLocation.id);
      setLocation(publishedLocation.id);
      setSelection(null);
      setViewportTarget({ id: publishedLocation.id, neighborhood: true, keepZoom: true });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [publishedLocation, sourceNavigation]);

  function followRelationship(relation: WorkflowRelationship, from: 'inline' | 'edge') {
    const target = relation.endpointPaths?.targetPath;
    const control = `${from}-${relation.id}`;
    const label = sourceNavigation?.pathTo(relation.from).at(-1)?.title ?? 'source';
    destinationRequest.current?.abort();
    setDestinationStatus(undefined);
    if (target && publication && !sourceNavigation?.pathTo(relation.open).length) {
      const request = new AbortController();
      destinationRequest.current = request;
      const viewport = viewportReader.current?.();
      const previous = { side, expanded, selection, location, focus, viewport, control, label };
      setDestinationStatus({ id: relation.id, label: 'Loading destination…' });
      void publication
        .loadRelationshipDestination(target, request.signal)
        .then((result) => {
          if (request.signal.aborted) return;
          if (!result) {
            setDestinationStatus({ id: relation.id, label: 'Destination unavailable' });
            return;
          }
          setDestinationStatus(undefined);
          if (viewport) setReturns((current) => [...current, { ...previous, viewport }]);
          handoffFocus.current = `[data-flow-step="${CSS.escape(result.id)}"]`;
        })
        .catch(() => {
          if (!request.signal.aborted)
            setDestinationStatus({ id: relation.id, label: 'Destination unavailable' });
        });
      return;
    }
    openSource(relation.open, true, control, label);
  }

  const inlineReferences = new Map<string, FlowChildPreview>();
  if (relationships && relationships.mode !== 'arrows') {
    for (const relation of relationships.items) {
      const path =
        relationships.mode === 'inline-toggle' ? pathToStep(flow.states, relation.open) : [];
      const destination = path.at(-1);
      const target = path.filter((step) => step.body);
      // The reference body reads the viewport only when activated.
      // eslint-disable-next-line react-hooks/refs
      inlineReferences.set(relation.from, {
        id: relation.id,
        label: relation.destination,
        condition: relation.label,
        control: `inline-${relation.id}`,
        expanded: destination?.body ? target.every((step) => expanded.has(step.id)) : undefined,
        onOpen: destination
          ? () => {
              setExpanded((current) => {
                const next = new Set(current);
                if (destination.body && target.every((step) => current.has(step.id)))
                  next.delete(relation.open);
                else target.forEach((step) => next.add(step.id));
                return next;
              });
              if (destination.body) setViewportTarget(undefined);
              else {
                setSelection(null);
                markLocation(destination.id, false);
              }
            }
          : () => followRelationship(relation, 'inline'),
      });
    }
  }
  if (publication && relationships?.mode === 'arrows') {
    const outgoing = new Map<string, WorkflowRelationship | undefined>();
    for (const relation of relationships.items) {
      if (
        !relation.endpointPaths ||
        relation.presentation?.kind === 'flow-step' ||
        relation.presentation?.kind === 'flow-entry'
      )
        continue;
      outgoing.set(relation.from, outgoing.has(relation.from) ? undefined : relation);
    }
    for (const [from, relation] of outgoing) {
      if (!relation) continue;
      const destination = sourceNavigation?.pathTo(relation.open).at(-1);
      const targetGroup =
        destination?.body && diagram.states.some((state) => state.id === destination.id)
          ? destination.id
          : undefined;
      // The reference reads the viewport and request controller only when activated.
      // eslint-disable-next-line react-hooks/refs
      inlineReferences.set(from, {
        id: relation.id,
        label:
          destinationStatus?.id === relation.id ? destinationStatus.label : relation.destination,
        condition: relation.label,
        control: `inline-${relation.id}`,
        expanded: targetGroup ? expanded.has(targetGroup) : undefined,
        onOpen: targetGroup
          ? () => toggle(targetGroup, false)
          : () => followRelationship(relation, 'inline'),
      });
    }
  }

  function followHandoff(id: string, source: 'edge' | 'path') {
    const handoff = handoffs.find((edge) => edge.handoff?.id === id);
    const viewport = viewportReader.current?.();
    if (!handoff || !viewport) return;
    const target = pathToStep(flow.states, handoff.to);
    if (!target.length) return;
    const label = path.at(-1)?.title ?? 'overview';
    setReturns((current) => [
      ...current,
      { side, expanded, selection, location, focus, viewport, control: `${source}-${id}`, label },
    ]);
    setExpanded(
      (current) =>
        new Set([...current, ...target.filter((step) => step.body).map((step) => step.id)]),
    );
    handoffFocus.current = `[data-flow-open="${handoff.to}:${handoff.to}"], [data-flow-step="${handoff.to}"]`;
    locate(handoff.to);
  }

  function goBack() {
    if (!previous) return;
    handoffFocus.current = `[data-handoff-control="${CSS.escape(previous.control)}"]`;
    setReturns((current) => current.slice(0, -1));
    setSide(previous.side);
    setExpanded(previous.expanded);
    setSelection(previous.selection);
    setLocation(previous.location);
    setFocus(previous.focus);
    setViewportTarget({ viewport: previous.viewport });
  }

  function closeSource() {
    if (selection) {
      const root = workspace.current;
      const origin = inspectTrigger.current;
      const nodeControl = root?.querySelector<HTMLElement>(
        `[data-flow-step="${CSS.escape(selection)}"]`,
      );
      inspectFocusReturn.current = origin?.isConnected ? origin : (nodeControl ?? null);
    }
    inspectTrigger.current = null;
    setSelection(null);
  }

  function inspectNode(id: string) {
    if (codeMap) markLocation(id, false);
    if (id === selection) {
      workspace.current?.querySelector<HTMLElement>('[data-workflow-inspector]')?.focus();
    } else {
      const active = workspace.current?.ownerDocument.activeElement;
      inspectTrigger.current =
        active instanceof HTMLElement &&
        (active.dataset.flowStep === id || active.dataset.canvasInspect === id)
          ? active
          : null;
      focusOnInspect.current = true;
      setInspection(undefined);
      setSelection(id);
    }
  }

  const ActionButton = presentation?.ActionButton;
  const PresentedInspector = presentation?.Inspector;
  const back = previous && { label: previous.label, onClick: goBack };
  const follow = nextHandoff && {
    id: nextHandoff.id,
    label: nextHandoff.action,
    onClick: () => followHandoff(nextHandoff.id, 'path'),
  };
  const onClear = focused ? clearFocus : undefined;
  const stage = (
    <div
      className="stage posthog-stage expandable-workflow-stage"
      data-inspector={Boolean(evidence) || undefined}
      data-hide-heading={hideHeading || undefined}
      data-source-navigation={Boolean(sourceNavigation) || undefined}
      data-handoff-navigation={handoffNavigation || undefined}
    >
      {hideHeading && <h1 className="sr-only">{title}</h1>}
      {!hideHeading && (
        <header className="posthog-heading">
          <h1>{title}</h1>
          {summary && <p>{summary[side]}</p>}
          <CanvasNavigationActions onClear={onClear} ActionButton={ActionButton} />
          {(handoffNavigation || sourceNavigation) && (
            <nav
              className="workflow-location"
              aria-label={t('canvasLocation')}
              title={sourceNavigation ? path.map((step) => step.title).join(' › ') : undefined}
            >
              <CanvasNavigationActions back={back} ActionButton={ActionButton} />
              <ol>
                {owner && <li className="workflow-location-owner">{owner}</li>}
                {displayedPath.length ? (
                  displayedPath.map((step, index) => (
                    <li key={step.id}>
                      {(owner || index > 0) && <ChevronRight size={13} aria-hidden="true" />}
                      {index === 1 && displayedPath !== path && <span aria-hidden="true">…</span>}
                      {index === displayedPath.length - 1 ? (
                        <span aria-current="location">{step.title}</span>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => locate(step.id)}
                        >
                          {step.title}
                        </Button>
                      )}
                    </li>
                  ))
                ) : (
                  <li aria-current="location">{t('canvasOverview')}</li>
                )}
              </ol>
              <CanvasNavigationActions follow={follow} ActionButton={ActionButton} />
            </nav>
          )}
        </header>
      )}
      {emptyState ?? (
        <AlgorithmGraph
          anchor={graphAnchor}
          diagram={graphDiagram}
          selected={evidence?.id}
          regions={regions}
          drilldowns={drilldowns}
          preserveViewport
          movableParents={movableParents}
          presentation={presentation?.graph}
          dragFromCard={dragFromCard}
          actions={
            hideHeading && (focused || previous || nextHandoff) ? (
              <CanvasNavigationActions
                onClear={onClear}
                back={back}
                follow={follow}
                ActionButton={ActionButton}
              />
            ) : undefined
          }
          inlineReferences={inlineReferences.size ? inlineReferences : undefined}
          located={focused ?? location ?? undefined}
          focused={focused ?? undefined}
          viewportTarget={viewportTarget}
          focusRestoreTarget={inspectFocusReturn}
          onFocusNode={nodeFocus ? focusNode : undefined}
          onPaneClick={focused ? clearFocus : undefined}
          registerViewportReader={
            handoffNavigation || sourceNavigation ? registerViewportReader : undefined
          }
          readableOverview={Boolean(sourceNavigation) && !fitOverview}
          onFollowHandoff={
            handoffNavigation || relationships?.mode === 'arrows'
              ? (id) => {
                  const relation = relationships?.items.find((item) => item.id === id);
                  if (relation && publication) {
                    const origin = workspace.current?.ownerDocument.activeElement;
                    inspectTrigger.current = origin instanceof HTMLElement ? origin : null;
                    focusOnInspect.current = true;
                    setInspection(undefined);
                    setSelection(id);
                  } else if (relation) followRelationship(relation, 'edge');
                  else if (handoffNavigation) followHandoff(id, 'edge');
                }
              : undefined
          }
          onSelect={(state) => inspectNode(state.id)}
        />
      )}
      {evidence &&
        (PresentedInspector ? (
          <PresentedInspector
            evidence={evidence}
            links={inspectedLinks}
            onNavigate={(id) => openSource(id, true)}
            onDismiss={closeSource}
          />
        ) : (
          <CanvasSourceInspector
            evidence={{ ...evidence, ...activeInspection?.value }}
            loading={Boolean(readEvidence) && !activeInspection}
            relationshipOptions={
              relationshipIds && (
                <div
                  className="detail-section"
                  role="group"
                  aria-label="Relationships on this edge"
                >
                  {relationships?.items
                    .filter((item) => relationshipIds.includes(item.id))
                    .map((item) => (
                      <Button
                        key={item.id}
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-pressed={selection === item.id}
                        onClick={() => {
                          if (selection === item.id) return;
                          setInspection(undefined);
                          setSelection(item.id);
                        }}
                      >
                        {item.action ?? `${item.label} ${item.destination}`}
                      </Button>
                    ))}
                </div>
              )
            }
            links={inspectedLinks}
            revision={revision}
            onNavigate={(id) => openSource(id, true)}
            onDismiss={closeSource}
            dependencies={
              direction === 'dependency-review' ? (
                <RepositoryDependencies
                  diagram={graphDiagram}
                  selected={evidence.id}
                  onInspect={(id) => {
                    inspectNode(id);
                    setFocus(id);
                    setViewportTarget({ id, neighborhood: true });
                  }}
                />
              ) : undefined
            }
          />
        ))}
    </div>
  );

  return (
    <main
      className={presentation?.className ?? 'narys posthog-review'}
      data-direction={
        direction === 'matte-graphite' || direction === 'evidence-dock' ? 'dark' : 'light'
      }
      data-look={direction ? undefined : 'carbon'}
      data-repository-design={direction}
      data-schematic
      data-source-navigation={Boolean(sourceNavigation) || undefined}
      data-publication={Boolean(publication) || undefined}
      ref={workspace}
      id={publication?.workspaceAnchor}
      tabIndex={publication ? -1 : undefined}
      aria-label={publication ? 'Repository architecture' : t('canvasTitle', { title })}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== 'Escape') return;
        if (evidence) closeSource();
        else if (focused) clearFocus();
      }}
    >
      {!emptyState && (
        <a
          className="canvas-skip-link"
          href={`#${graphAnchor}`}
          onClick={(event) => {
            event.preventDefault();
            event.currentTarget.ownerDocument.getElementById(graphAnchor)?.focus();
          }}
        >
          {t('canvasSkipToGraph')}
        </a>
      )}
      {publication?.projectBar ?? presentation?.projectBar ?? (
        <CanvasProjectBar merge={merge} snapshot={snapshot} actions={projectActions} />
      )}
      {merge && (
        <WalkthroughNavigation
          levels={[{ id: 'overview', label: section, title: section, kind: 'overview' }]}
          mergeId={merge.id}
          side={side}
          revisions={merge.commits}
          onBack={() => {}}
          onLevel={() => {}}
          onSide={(next) => {
            if (next === side) return;
            setSide(next);
            setViewportTarget(location ? { id: location } : undefined);
          }}
        />
      )}
      {codeMap ? (
        <div className="expandable-with-code-map">
          <ExpandableCodeMap
            states={flow.states}
            repository={repositoryIndex}
            inventoryOnly={Boolean(emptyState)}
            expanded={expanded}
            active={location ?? undefined}
            onToggle={(id) => toggle(id, true)}
            defaultOpen={presentation?.codeMapInitiallyOpen}
            focused={nodeFocus ? focused : undefined}
            onLocate={nodeFocus ? (id) => focusNode(id, { id, neighborhood: true }) : locate}
            onOverview={
              (repositoryIndex || publication) && !emptyState ? returnToOverview : undefined
            }
            files={publication?.files}
            initiallyFiles={publication?.initiallyFiles}
            onFilesView={publication?.onFilesView}
            search={publication?.search}
            footer={publication?.footer}
            sourceNavigation={sourceNavigation}
            onOpenSource={sourceNavigation ? openSource : undefined}
          />
          {stage}
        </div>
      ) : (
        stage
      )}
    </main>
  );
}
