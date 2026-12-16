import type { ArchitectureEdge } from '@narys/ui/components/architecture-edge';
import {
  architectureFlowOptions,
  type ArchitectureFlowNode,
  ArchitectureViewportControls,
} from '@narys/ui/components/architecture-flow';
import { nodeClassification, nodeFocusBounds } from '@narys/ui/components/architecture-node';
import { Button } from '@narys/ui/components/button';
import type { ContextualInspection } from '@narys/ui/components/contextual-inspection';
import { Separator } from '@narys/ui/components/separator';
import {
  canExpand,
  layoutArchitectureMap,
  type MapAnchor,
  type MapItem,
  type MapInspection,
} from '@narys/ui/lib/architecture-map-layout';
import { cn } from '@narys/ui/lib/utils';
import {
  Background,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewportStore,
  type Viewport,
} from '@xyflow/react';
import { ArrowLeft, ArrowRight, ChevronRight, Layers, ScanSearch, X } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from 'react';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import {
  callerHighlights,
  type callerViews,
  type InvestigationScene,
} from '../../fixtures/projection/callers';

import type { sqlViews } from '../../fixtures/projection/sql-access';
import { TablePanel } from './sql-access-panel';
import type { workflowViews } from '../../fixtures/projection/workflow-access';
import { WorkflowPanel, WorkflowPicker } from './workflow-access-panel';
import type { BranchView, branchViews } from '../../fixtures/projection/branches';
import {
  type ChooseEdge,
  inlineControls,
  inlineMarks,
  originMarks,
  inlineEdge,
  inlineViewport,
} from './inline-branch-layout';
import {
  controlSummaries,
  type Preview,
  type Summary,
} from '../../fixtures/projection/control-summaries';
import { Ancestry, BranchPanel, BranchPicker, CheckList, StructurePicker } from './branch-panel';
import { InspectorHeader, InspectorSource } from './inspector-section';
import type { BranchFork } from './branch-alternatives';
import { inlineChoices, type InlineChoice } from '../../fixtures/projection/inline-branches';

type Frame = {
  inline?: boolean;
  connection?: string;
  preview?: Preview;
  browse?: Summary;
  checks?: { returnTo?: string };
  pathIndices?: readonly number[];
  fork?: BranchFork;
  sourceCollapsed?: boolean;
  // Inspect a placement without changing which decision owns the highlighted path.
  inspectedStep?: string;
  branchSource?: BranchView['root'] | null;
  reference?: BranchView['references'][number];
  statement?: string;
  scene: InvestigationScene;
  open: ReadonlySet<string>;
  anchor?: MapAnchor;
  selected?: string;
  highlight?: boolean;
  site?: string;
  exact?: boolean;
};
type ReturnPoint = { frame: Frame; viewport: Viewport };

function start(scene: InvestigationScene, selected?: string, choice?: InlineChoice): Frame {
  if (choice) return revealChoice(scene, new Set(scene.open), choice);
  return { scene, open: new Set(scene.open), selected };
}
function revealChoice(
  scene: InvestigationScene,
  open: ReadonlySet<string>,
  choice: InlineChoice,
): Frame {
  const selected = choice.item.node.id;
  const visible = new Set([...open, ...choice.parents]);
  if (canExpand(choice.item)) visible.add(selected);
  return { scene, selected, inline: true, open: visible };
}

// Disambiguate repeated labels in focused call, source and SQL views.
function inspectionLabel(item: MapItem, label: string, detail?: string) {
  if (detail && item.node.recordKind === 'sql_database.SqlStatementDefinition')
    return 'Inspect ' + label + ' at ' + detail;
  if (detail && item.node.kind === 'Operation') return 'Inspect ' + detail + ' call';
  if (detail && item.node.kind === 'Callable') return 'Inspect ' + label + ' in ' + detail;
  return 'Inspect ' + label;
}

type Props = {
  initialChoice?: string;
  branches?: ReturnType<typeof branchViews>;
  title: string;
  views: ReturnType<typeof callerViews>;
  overview: InvestigationScene;
  initial?: string;
  workflowAccess?: ReturnType<typeof workflowViews>;
  layoutWorkflow?: (
    scene: InvestigationScene,
    layout: ReturnType<typeof layoutArchitectureMap>,
  ) => void;
  resolveGitHubLink?: ComponentProps<typeof ContextualInspection>['resolveGitHubLink'];
  workflows?: ReadonlyMap<string, InvestigationScene>;
  details?: ReadonlyMap<string, string>;
  access?: ReturnType<typeof sqlViews>;
  workflowHeader?: (
    scene: InvestigationScene,
    open: ReadonlySet<string>,
    reset: (anchor: string) => void,
  ) => ReactNode;
  workflowDisclosure?: (scene: InvestigationScene) => string | undefined;
};

function Canvas({
  initialChoice,
  title,
  views,
  overview,
  initial,
  workflows,
  resolveGitHubLink,
  layoutWorkflow,
  details,
  access,
  workflowHeader,
  workflowDisclosure,
  workflowAccess,
  branches,
}: Props) {
  const { scenes: callers, inspectionFor, replay } = views;
  const id = useId();
  const colorScheme = useCatalogColorScheme();
  const resetFrame = () =>
    start(
      overview,
      initial,
      initialChoice
        ? inlineChoices(overview.data, branches, inspectionFor).get(initialChoice)
        : undefined,
    );
  const [frame, setFrame] = useState(resetFrame);
  const { scene, selected, open, anchor } = frame;
  const choices = useMemo(
    () => inlineChoices(scene.data, branches, inspectionFor),
    [scene, branches, inspectionFor],
  );
  const { summaries, lineage, checks } = useMemo(
    () => controlSummaries(scene, branches, choices, inspectionFor),
    [scene, branches, choices, inspectionFor],
  );
  const preview = frame.preview;
  const inline = frame.inline && selected ? choices.get(selected) : undefined;
  const isolated = scene.branchId ? branches?.entries.get(scene.branchId) : undefined;
  const choice = inline ?? preview?.placement;
  const branch = isolated ?? preview?.branch ?? inline?.branch;
  const paths = frame.pathIndices?.map((index) => branch?.paths[index]);
  const firstDestination = paths?.[0]?.destination;
  const destination =
    firstDestination &&
    paths?.every((path) => path?.destination?.node.id === firstDestination.node.id)
      ? firstDestination
      : undefined;
  const workflow = scene.accessId ? workflowAccess?.entries.get(scene.accessId) : undefined;
  const related = scene.workflowId ? workflowAccess?.entries.get(scene.workflowId) : undefined;
  const effect = workflow?.sites.find((s) => s.id === frame.statement);
  const target = selected && scene === overview ? callers.get(selected) : undefined;
  const focus = frame.highlight ? target : undefined;
  const matches = focus ?? scene;
  const rows = Array.from(matches.callers?.entries() ?? []);
  const locations = rows.flatMap(([key, row]) => row.sites.map((site) => ({ key, row, site })));
  const picked = locations.find(({ site }) => site.id === frame.site);
  const callerId = focus ? picked?.key : selected;
  const caller = callerId ? matches.callers?.get(callerId) : undefined;
  const site = picked?.site ?? caller?.sites[0];
  const next = target ?? (callerId && caller ? workflows?.get(callerId) : undefined);
  const [history, setHistory] = useState<ReturnPoint[]>([]);
  const previous = history.at(-1);
  const surface = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const followButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const nodeSource = useRef<HTMLDivElement>(null);

  const trigger = useRef<HTMLElement | null>(null);
  const keyboard = useRef(false);
  const focusInspector = useRef(false);
  const camera = useRef<{ focus?: string } | { restore: Viewport } | null>({});
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);
  const { viewportInitialized, getViewport, setViewport } = useReactFlow<
    ArchitectureFlowNode,
    ArchitectureEdge
  >();

  function follow(next: InvestigationScene, selected?: string) {
    camera.current = {};
    setHistory([...history, { frame, viewport: getViewport() }]);
    setFrame({
      ...start(next, selected),
      site: selected ? site?.id : undefined,
      statement: frame.statement,
    });
    trigger.current = null;
    heading.current?.focus({ preventScroll: true });
  }
  const startParents = initialChoice ? choices.get(initialChoice)?.parents : undefined;
  const firstBody = startParents?.findIndex((id) => summaries.has(id)) ?? -1;
  const overviewParents = startParents?.slice(0, Math.max(firstBody, 0));
  const atOverview =
    overviewParents?.length === open.size && overviewParents.every((id) => open.has(id));
  function showOverview() {
    camera.current = { focus: overviewParents?.at(-1) };
    setHistory([]);
    setFrame({ scene, open: new Set(overviewParents) });
    trigger.current = null;
    heading.current?.focus({ preventScroll: true });
  }
  function showMember(id: string) {
    const parents = choice?.parents ?? [];
    const at = parents.indexOf(id);
    if (at < 0 && id !== choice?.item.node.id && !graph.visible.has(id)) return;
    setHistory([...history, { frame, viewport: getViewport() }]);
    camera.current = { focus: id };
    if (choice && id === choice.item.node.id) {
      focusInspector.current = true;
      setFrame(revealChoice(scene, open, choice));
    } else {
      setFrame({
        scene,
        open: new Set([...open, ...parents.slice(0, Math.max(at, 0))]),
        selected: id,
        inline: choices.has(id),
      });
    }
  }
  function back() {
    if (!previous) return;
    camera.current = { restore: previous.viewport };
    setHistory(history.slice(0, -1));
    setFrame(previous.frame);
  }
  const toggleButton = useRef<HTMLButtonElement>(null);
  function toggle() {
    setFrame({ ...frame, highlight: !focus, site: undefined, exact: false });
    toggleButton.current?.focus({ preventScroll: true });
  }
  function clearSelection() {
    setFrame({ scene, open, anchor });
  }
  function close() {
    clearSelection();
    const target = trigger.current;
    (target?.isConnected ? target : heading.current)?.focus({ preventScroll: true });
  }
  const selectDestination = useCallback(
    (key: string) => {
      const indices = isolated?.paths.flatMap((p, index) =>
        p.destination?.node.id === key ? [index] : [],
      );
      setFrame(
        indices?.length
          ? { scene, open, anchor, selected: key, pathIndices: indices }
          : { scene, open, anchor },
      );
    },
    [scene, open, anchor, isolated],
  );
  const inspect = useCallback(
    (item: MapItem, button: HTMLElement) => {
      const key = item.node.id;
      trigger.current = button;
      if (choices.has(key)) {
        focusInspector.current = button.matches(':focus-visible');
        setFrame({ scene, open, anchor, selected: key, inline: true });
        return;
      }
      if (inline) {
        // A shared continuation may itself be the first step of another
        // path. Inspecting it must not select that other outcome.
        if (inline.paths.some((links) => links.slice(1).some((link) => link.target === key))) {
          setFrame((current) => {
            const records = current.pathIndices?.map((i) =>
              inline.branch.paths[i]?.trace.find(
                (entry) => entry.node.primaryId === item.node.primaryId,
              ),
            );
            const reached = records?.every(Boolean) && records[0];
            return reached
              ? { ...current, inspectedStep: key, branchSource: reached }
              : { scene, open, anchor, selected: key };
          });
          return;
        }
        const indices = inline.paths.flatMap((links, i) => (links[0]?.target === key ? [i] : []));
        if (indices.length) {
          const destination = inline.branch.paths[indices[0]]?.destination;
          setFrame({
            scene,
            open,
            anchor,
            selected: inline.item.node.id,
            inline: true,
            pathIndices: indices,
            inspectedStep: key,
            branchSource:
              destination?.node.primaryId === item.node.primaryId ? destination : undefined,
          });
          return;
        }
      }
      if (isolated) {
        selectDestination(key);
        return;
      }
      if (button.matches(':focus-visible'))
        requestAnimationFrame(() => {
          (followButton.current ?? panel.current?.querySelector('button'))?.focus({
            preventScroll: true,
          });
        });
      setFrame((value) => {
        if (workflow) {
          const sites = workflow.sites.filter((s) => s.sql.target.node.id === key);
          return {
            scene: value.scene,
            open: value.open,
            anchor: value.anchor,
            selected: key,
            statement: sites.length === 1 ? sites[0]?.id : undefined,
          };
        }
        const destinations = access?.byStatement
          .get(key)
          ?.filter(({ tableId }) =>
            value.scene.data.links.some((link) => link.source === key && link.target === tableId),
          );
        if (destinations?.length === 1) {
          const [hit] = destinations;
          return {
            scene: value.scene,
            open: value.open,
            anchor: value.anchor,
            selected: hit.tableId,
            statement: hit.siteId,
          };
        }
        const match =
          value.highlight && value.selected
            ? callers.get(value.selected)?.callers?.get(key)
            : undefined;
        return match
          ? { ...value, site: match.sites[0]?.id, exact: false }
          : { scene: value.scene, open: value.open, anchor: value.anchor, selected: key };
      });
    },
    [callers, access, workflow, isolated, inline, choices, selectDestination, scene, open, anchor],
  );
  const narrow = width < 720;
  const graph = useMemo(() => {
    function controls(item: MapItem) {
      const key = item.node.id;
      const choice = choices.get(key);
      const expandable = !scene.callers && canExpand(item);
      const table = access?.tables.get(item.node.primaryId);
      const label = table
        ? table.name + ' table'
        : (item.label ?? (!item.detail ? callers.get(key)?.helper : undefined) ?? item.node.label);
      const detail =
        choice && !choice.branch.outcomes.length
          ? choice.branch.summary
          : (details?.get(key) ?? item.detail);
      const summary = expandable && !open.has(key) ? summaries.get(key) : undefined;
      return {
        label,
        detail,
        switchLabel: !!choice,
        summary: summary?.map((part) => ({
          label: part.label,
          onPreview: part.choices.length
            ? (button: HTMLElement) => {
                trigger.current = button;
                focusInspector.current = true;
                const target = part.choices.length === 1 ? part.choices[0] : undefined;
                setFrame({
                  scene,
                  open,
                  anchor,
                  selected: key,
                  preview: target,
                  browse: target ? undefined : part,
                });
              }
            : undefined,
        })),
        inspectLabel: choice
          ? (item.node.kind === 'Selection' ? 'Inspect switch ' : 'Inspect decision ') + label
          : expandable && inspectionFor(key, open)
            ? undefined
            : inspectionLabel(item, label, detail),
        onInspect: (button: HTMLElement) => inspect(item, button),
        ...(expandable && {
          expansion: {
            expanded: open.has(key),
            onExpandedChange: (expand: boolean) => {
              const fixed = layout.anchors.get(key);
              const next = new Set(open);
              if (expand) next.add(key);
              else next.delete(key);
              setFrame((value) =>
                value.selected === key && (value.preview || value.browse)
                  ? { scene, open: next, anchor: fixed }
                  : {
                      ...value,
                      open: next,
                      anchor: fixed,
                      ...(value.fork && {
                        fork: undefined,
                        pathIndices: undefined,
                        inspectedStep: undefined,
                        branchSource: undefined,
                      }),
                    },
              );
            },
          },
        }),
      };
    }
    // Keep sibling branches available for direct selection at every width.
    const data =
      narrow && workflow
        ? {
            columns: [[], scene.data.columns[1], scene.data.columns[2]] as const,
            links: scene.data.links.filter((link) => link.source !== workflow.root.target.node.id),
          }
        : scene.data;
    const layout = layoutArchitectureMap(
      workflow && !workflow.sites.length ? scene.data : data,
      open,
      controls,
      narrow,
      anchor,
      frame.fork,
    );
    if (workflow && !narrow) {
      for (const edge of layout.edges) {
        if (edge.data?.lane && edge.source === workflow.root.target.node.id) {
          edge.data.lane.labelX -= 28;
          if (edge.data.label.length > 20) edge.data.label = 'Via calls';
        }
      }
    }
    if (scene.method) layoutWorkflow?.(scene, layout);
    // In a stacked view label a fan-out at each destination and a fan-in at each source.
    if (narrow && (access || workflow || isolated))
      for (const edge of layout.edges) {
        const source = layout.visible.get(edge.source);
        if (
          edge.data &&
          (isolated || workflow || access?.byStatement.has(edge.source)) &&
          source?.handles.some((h) => h.id === edge.sourceHandle && h.position === Position.Right)
        )
          edge.data.labelBelow =
            isolated && source ? (layout.visible.get(edge.target)?.y ?? source.y) - source.y : 0;
      }
    return layout;
  }, [
    open,
    anchor,
    frame.fork,
    scene,
    inspect,
    narrow,
    access,
    details,
    inspectionFor,
    callers,
    layoutWorkflow,
    workflow,
    choices,
    summaries,
    isolated,
  ]);

  const sideLabels =
    narrow &&
    (!!scene.callers ||
      !!isolated ||
      scene.data.columns[1].some(
        (item) => item.node.recordKind === 'sql_database.SqlStatementDefinition',
      ));
  const active = selected && graph.visible.get(selected);
  const trail = inline?.parents
    .map((id) => {
      const item = graph.visible.get(id)?.item;
      return item?.label ?? item?.node.label;
    })
    .filter(Boolean)
    .join('  /  ');
  const hiddenDestinations = !!inline?.item.children?.length && !open.has(inline.item.node.id);
  const selectedLineage = active && !branch ? lineage.get(active.item.node.id) : undefined;
  const selectedChecks = active && !focus && !site ? checks.get(active.item.node.id) : undefined;
  const classification = active ? nodeClassification(active.item.node) : undefined;
  const selectionTitle = caller
    ? caller.method + ' · ' + matches.helper
    : (target?.helper ?? (active ? (active.item.label ?? active.item.node.label) : ''));
  const selectedWorkflow =
    active && scene === overview && !focus
      ? workflowAccess?.entries.get(active.item.node.primaryId)
      : undefined;
  const table = active ? access?.tables.get(active.item.node.primaryId) : undefined;
  const statementNode = table?.sites.find((hit) => hit.id === frame.statement)?.binding.target.node
    .id;
  const focusStatement = effect?.sql.target.node.id ?? statementNode;
  const visibleStatement =
    narrow && focusStatement && graph.visible.has(focusStatement) ? focusStatement : undefined;
  const shownFlows = [...graph.visible.values()].flatMap(({ item, expanded }) =>
    expanded && item.flow ? [item.flow] : [],
  );
  const disclosures = [
    branch && 'Static paths · Execution unverified',
    workflowDisclosure?.(scene) ??
      ((branch?.result.incomplete ||
        shownFlows.some((flow) => flow.coverage.status === 'partial')) &&
        'Partial flow coverage'),
    shownFlows.some((flow) => flow.limitations.some((entry) => entry.subjectKind === 'CallSite')) &&
      'Unresolved calls',
    (scene.method ||
      shownFlows.length > 0 ||
      inline?.branch.paths.some((p) => p.exceptions.length)) &&
      'Exceptions hidden',
  ].filter(Boolean);
  const binding: MapInspection | undefined = site
    ? frame.exact
      ? site.exact
      : (site.context ?? site.exact)
    : selected
      ? (inspectionFor(selected, open) ?? access?.inspectionFor(selected))
      : undefined;
  const marks = useMemo(
    () => (focus ? callerHighlights(scene.data, graph.visible, focus) : undefined),
    [graph, scene, focus],
  );
  const controls = useMemo(() => inlineControls(graph, choices), [graph, choices]);
  const connection = frame.connection
    ? graph.edges.find((edge) => edge.id === frame.connection)
    : undefined;
  const route = useMemo(
    () =>
      inlineMarks(controls, hiddenDestinations ? undefined : inline, frame.pathIndices, connection),
    [controls, hiddenDestinations, inline, frame.pathIndices, connection],
  );
  const emphasis = marks ?? (route.active ? route : undefined);
  const chooseEdge = useCallback<ChooseEdge>(
    (edge, outcome, button) => {
      if (!outcome) {
        setFrame({ scene, open, anchor, connection: edge.id });
        return;
      }
      const { choice, indices } = outcome;
      if (choice !== inline || !trigger.current?.closest('.react-flow__node'))
        trigger.current = button ?? null;
      const source = graph.visible.get(choice.item.node.id);
      const closing = frame.fork?.source === edge.source && frame.fork.target === edge.target;
      const fork = closing ? undefined : outcome.fork;
      setFrame({
        scene,
        open,
        anchor: fork && source ? { id: edge.source, x: source.x, y: source.y } : anchor,
        inline: true,
        selected: choice.item.node.id,
        pathIndices: closing ? undefined : indices,
        fork,
      });
    },
    [scene, open, anchor, inline, frame.fork, graph],
  );
  const selectPath = useCallback((id: string) => {
    setFrame((current) => {
      const { fork } = current;
      const path = fork?.paths.find((p) => p.id === id);
      if (!fork || !path) return current;
      const selected = current.pathIndices?.length === 1 && current.pathIndices[0] === path.index;
      return {
        ...current,
        pathIndices: selected ? fork.paths.map((p) => p.index) : [path.index],
        branchSource: undefined,
        inspectedStep: undefined,
        reference: undefined,
      };
    });
  }, []);
  const inspectedStep =
    frame.inspectedStep && graph.visible.has(frame.inspectedStep) ? frame.inspectedStep : undefined;
  const selectedNode = inspectedStep ?? selected;
  // A canvas placement can carry invocation evidence absent from the branch trace.
  const step = inspectedStep && frame.branchSource ? inspectionFor(inspectedStep, open) : undefined;
  const trace = frame.branchSource?.binding.target;
  const stepSource =
    step &&
    trace &&
    step.target.node.id === inspectedStep &&
    step.target.node.primaryId === trace.node.primaryId &&
    step.target.request.snapshotId === trace.request.snapshotId &&
    step.target.request.evidenceId === trace.request.evidenceId &&
    JSON.stringify(step.target.context) === JSON.stringify(trace.context)
      ? { binding: step, replay }
      : undefined;
  const reference =
    frame.reference && branch?.references.includes(frame.reference) ? frame.reference : undefined;
  const {
    nodes: originNodes,
    edges: originEdges,
    reveal: revealParents,
  } = useMemo(() => originMarks(controls, inline, reference), [controls, inline, reference]);
  const nodes = useMemo(
    () =>
      graph.nodes.map((node) => ({
        ...node,
        selected:
          node.id === selectedNode || node.id === statementNode || node.id === effect?.table.id,
        className: cn(
          node.className,
          // Muting a whole control with opacity makes the smaller counts unreadable.
          emphasis &&
            !emphasis.kept.has(node.id) &&
            !originNodes.has(node.id) &&
            'text-muted-foreground [&:not(:hover,:focus-within)_[data-node-id]]:bg-muted! [&:not(:hover,:focus-within)_[data-node-id]]:text-muted-foreground! [&:not(:hover,:focus-within)_svg]:text-muted-foreground!',
          (originNodes.has(node.id) || emphasis?.highlighted.has(node.id)) &&
            'rounded-sm ring-2 ring-action ring-offset-2 ring-offset-background',
        ),
      })),
    [graph, emphasis, selectedNode, statementNode, effect, originNodes],
  );
  const activePath =
    frame.pathIndices?.length === 1
      ? frame.fork?.paths.find((path) => path.index === frame.pathIndices?.[0])?.id
      : undefined;
  const edges = useMemo(
    () =>
      graph.edges.map((edge) => {
        if (isolated && edge.data?.witnesses?.length) {
          return {
            ...edge,
            selected: selected === edge.target,
            data: {
              ...edge.data,
              outcome: {
                name: 'Highlight ' + edge.ariaLabel,
                choose: () => selectDestination(edge.target),
              },
            },
          };
        }
        if (marks && edge.data) {
          const ids = [...new Set(edge.data.witnesses?.filter((id) => marks.sites.has(id)))];
          const single = ids.length === 1 && ids[0] ? marks.sites.get(ids[0]) : undefined;
          if (ids.length) {
            const label = single
              ? (single.possible ? 'Possible · ' : '') + single.label
              : ids.length + ' calls';
            return { ...edge, selected: true, data: { ...edge.data, label } };
          }
        }
        if (
          effect &&
          edge.data?.witnesses?.some((w) => w === effect.invocationId || w === effect.effectId)
        )
          return { ...edge, selected: true };
        if (frame.statement && edge.data?.witnesses?.includes(frame.statement))
          return { ...edge, selected: true };
        if (scene.callers && edge.source === selected) return { ...edge, selected: true };
        if (marks)
          return {
            ...edge,
            className: cn(edge.className, 'opacity-25'),
            data: edge.data && { ...edge.data, hideUntilSelected: true },
          };
        return choices.size
          ? inlineEdge(edge, route, chooseEdge, originEdges.has(edge.id), selectPath, activePath)
          : edge;
      }),
    [
      graph,
      marks,
      scene,
      selected,
      frame.statement,
      effect,
      isolated,
      selectDestination,
      route,
      choices,
      originEdges,
      chooseEdge,
      activePath,
      selectPath,
    ],
  );

  useLayoutEffect(() => {
    if ((selected && !active) || (frame.connection && !connection))
      setFrame((value) => ({ scene: value.scene, open: value.open, anchor: value.anchor }));
  }, [selected, active, frame.connection, connection]);
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [selected, frame.preview]);
  // Focus the newly mounted controls before paint. A deferred callback can
  // steal focus from the next option just before Enter activates it.
  useLayoutEffect(() => {
    if (!focusInspector.current) return;
    focusInspector.current = false;
    const primary = panel.current?.querySelector<HTMLButtonElement>('[data-inspector-focus]');
    primary?.focus({ preventScroll: true });
    primary?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [frame]);
  useLayoutEffect(() => {
    // Only explicit navigation requests a camera change. Expanding a node
    // can both reflow the graph and resize the canvas through its inspector.
    const request = camera.current;
    if (!request || !viewportInitialized || !width || !height) return;
    if ('restore' in request) {
      // History already has the exact viewport. Return focus in the same commit
      // even when a restored header changes the canvas height.
      camera.current = null;
      void setViewport(request.restore);
      (
        panel.current?.querySelector<HTMLButtonElement>('[data-reveal]') ??
        followButton.current ??
        surface.current?.parentElement?.querySelector<HTMLButtonElement>('[data-show-access]') ??
        panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]') ??
        panel.current?.querySelector<HTMLButtonElement>('[data-inspector-focus]')
      )?.focus({ preventScroll: true });
      return;
    }
    if (surface.current?.clientWidth !== width || surface.current.clientHeight !== height) return;
    camera.current = null;
    const items = [...graph.visible.values()];
    const viewport = inline && inlineViewport(inline, graph, width, height, narrow);
    if (viewport) {
      void setViewport(viewport);
      return;
    }
    const left = Math.min(...items.map((p) => p.x));
    // Stacked incoming calls use an outside lane for their source labels.
    const span = sideLabels ? graph.width : Math.max(...items.map((p) => p.x + p.width)) - left;
    const zoom = Math.min(
      Math.max(0.74, (width - 40) / span),
      Math.max(0.78, (height - 90) / graph.height),
      1.18,
    );
    let x = (width - span * zoom) / 2 - left * zoom;
    let y = (height - graph.height * zoom - 36) / 2;
    const focus =
      graph.visible.get(visibleStatement ?? request.focus ?? selected ?? '') ?? items[0];
    if (focus) {
      const right = (focus.x + Math.min(focus.width, (width - 32) / zoom)) * zoom;
      const bottom =
        (focus.y + Math.min(request.focus ? 104 : focus.height, (height - 92) / zoom)) * zoom;
      x = Math.max(16 - focus.x * zoom, Math.min(x, width - 16 - right));
      y = Math.max(16 - focus.y * zoom, Math.min(y, height - 76 - bottom));
    }
    void setViewport({ x, y, zoom });
  }, [
    frame,
    graph,
    height,
    width,
    viewportInitialized,
    setViewport,
    sideLabels,
    visibleStatement,
    inline,
    narrow,
  ]);

  function reveal(target: HTMLElement) {
    if (
      !keyboard.current ||
      !target.matches(':focus-visible') ||
      !target.closest('.react-flow__node, .react-flow__edgelabel-renderer')
    )
      return;
    const bounds = surface.current?.getBoundingClientRect();
    if (!bounds) return;
    const box = nodeFocusBounds(target);
    const dx = Math.max(0, bounds.left + 8 - box.left) + Math.min(0, bounds.right - 8 - box.right);
    const dy = Math.max(0, bounds.top + 8 - box.top) + Math.min(0, bounds.bottom - 64 - box.bottom);
    if (dx || dy) {
      const { x, y, zoom } = getViewport();
      void setViewport({ x: x + dx, y: y + dy, zoom });
    }
  }

  return (
    <main
      className="flex h-dvh min-w-0 flex-col overflow-hidden bg-background text-foreground"
      onPointerDownCapture={() => {
        keyboard.current = false;
      }}
      onKeyDownCapture={() => {
        keyboard.current = true;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        if (inline && frame.pathIndices) setFrame({ scene, open, anchor, inline: true, selected });
        else if (connection || (isolated && selected)) clearSelection();
        else if (focus) toggle();
        else if (active) close();
        else back();
      }}
    >
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 sm:h-16 sm:gap-6 sm:px-6">
        <h1 className="flex items-center gap-2 font-heading text-base font-semibold sm:text-lg">
          <Layers className="size-5" aria-hidden="true" />
          {title}
        </h1>
        <Separator orientation="vertical" decorative className="h-6 data-vertical:self-center" />
        <span className="text-xs font-semibold sm:text-sm">Architecture</span>
        {!scene.title && !previous && trail && (
          <span
            className="hidden min-w-0 truncate text-sm text-muted-foreground lg:block"
            title={trail}
          >
            {trail}
          </span>
        )}
        <Button
          className="ms-auto"
          variant="ghost"
          onClick={() => {
            camera.current = {};
            trigger.current = null;
            setHistory([]);
            setFrame(resetFrame());
          }}
        >
          Reset
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section aria-label="Investigation map" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className={cn(
              'relative flex flex-col items-start gap-1 px-4 pt-3 pb-2 sm:px-8 sm:pt-5',
              !scene.title && !previous && 'sr-only',
            )}
          >
            {previous && (
              <Button variant="link" className="h-6 px-0 text-sm" onClick={back}>
                <ArrowLeft aria-hidden="true" />
                {previous.frame.preview
                  ? 'Back to preview'
                  : previous.frame.scene.branchId || previous.frame.inline
                    ? 'Back to previous branch'
                    : previous.frame.scene.helper
                      ? 'Back to callers of ' + previous.frame.scene.helper
                      : previous.frame.scene.method
                        ? 'Back to ' + previous.frame.scene.method
                        : 'Back to system'}
              </Button>
            )}
            <h2
              ref={heading}
              tabIndex={-1}
              className={cn(
                'font-heading text-lg font-semibold outline-none sm:text-2xl',
                !scene.title && 'sr-only',
              )}
              aria-live="polite"
            >
              {scene.title || title + ' architecture'}
              {scene.file && (
                <span className="ms-4 hidden font-mono text-base font-normal text-muted-foreground sm:inline">
                  {scene.file}
                </span>
              )}
            </h2>
            {initialChoice && scene === overview && !atOverview && !previous && (
              <Button
                variant="link"
                className="h-6 px-0 text-sm md:absolute md:end-8 md:top-6"
                onClick={showOverview}
              >
                <ArrowLeft aria-hidden="true" /> Workflow overview
              </Button>
            )}
            {isolated && branches && (
              <div className="md:absolute md:end-8 md:top-5">
                <BranchPicker
                  branch={isolated}
                  catalog={branches}
                  select={(next) => {
                    camera.current = {};
                    trigger.current = null;
                    setFrame(start(next));
                  }}
                />
              </div>
            )}
            {related && (
              <Button
                data-show-access=""
                className="my-1 md:absolute md:end-8 md:top-4"
                onClick={() => follow(related.scene)}
              >
                Show data access <ArrowRight aria-hidden="true" />
              </Button>
            )}
            {workflow && workflowAccess && !previous && (
              <div className="md:absolute md:end-8 md:top-5">
                <WorkflowPicker
                  workflow={workflow}
                  entries={workflowAccess.entries}
                  select={(next) => {
                    camera.current = {};
                    trigger.current = null;
                    setFrame(start(next.scene));
                  }}
                />
              </div>
            )}
            {workflowHeader?.(scene, open, (id) => {
              camera.current = { focus: id };
              setFrame(start(scene));
            }) ?? (
              <p
                className={cn(
                  'text-xs text-muted-foreground sm:text-sm',
                  (initialChoice || isolated) && 'max-sm:sr-only',
                  inline && 'max-w-full truncate',
                )}
                aria-live="polite"
              >
                {focus ? (
                  <span className="font-medium text-action">
                    {rows.length} direct {rows.length === 1 ? 'caller' : 'callers'} of{' '}
                    {focus.helper} · {locations.length} call{' '}
                    {locations.length === 1 ? 'site' : 'sites'}
                  </span>
                ) : connection ? (
                  connection.ariaLabel
                ) : atOverview ? (
                  'Select a count to preview the decisions and switches inside a workflow.'
                ) : inline && trail && inline.parents.length > 1 ? (
                  trail
                ) : inline ? (
                  'Select a branch label to follow its path.'
                ) : (
                  scene.hint
                )}
              </p>
            )}
          </div>
          <div
            ref={surface}
            className="relative min-h-0 flex-1"
            onFocusCapture={(event) => reveal(event.target)}
          >
            <ReactFlow<ArchitectureFlowNode, ArchitectureEdge>
              {...architectureFlowOptions}
              id={id}
              className={cn(
                architectureFlowOptions.className,
                // React Flow raises links between expanded groups above ordinary edges.
                String.raw`[&_.react-flow\_\_edgelabel-renderer]:z-[1010]`,
              )}
              forceColorMode={colorScheme}
              nodes={nodes}
              edges={edges}
              onPaneClick={clearSelection}
              onEdgeClick={(_, edge) => edge.data?.outcome?.choose()}
              nodesDraggable={false}
              panOnScroll
              zoomOnScroll={false}
              preventScrolling={false}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              zoomOnDoubleClick={false}
              minZoom={0.1}
            >
              <Background gap={20} size={1} color="var(--border)" />
              <ArchitectureViewportControls
                fitOptions={
                  sideLabels
                    ? {
                        padding: { left: '16px', right: '110px', top: '16px', bottom: '72px' },
                      }
                    : undefined
                }
              />
            </ReactFlow>
          </div>
          {disclosures.length > 0 && (
            <p
              className={cn(
                'shrink-0 px-4 pb-3 text-xs text-muted-foreground sm:px-8',
                branch && 'max-sm:sr-only',
              )}
            >
              {disclosures.join(' · ')}
            </p>
          )}
        </section>
        {(active || workflow || branch) && (
          <aside
            ref={panel}
            tabIndex={workflow && workflow.sites.length === 0 ? 0 : undefined}
            aria-label="Selection"
            className={cn(
              'flex h-[45dvh] max-h-[45dvh] min-w-0 shrink-0 flex-col overflow-auto overscroll-contain border-t bg-card lg:h-auto lg:max-h-none lg:w-[min(30vw,28rem)] lg:border-s lg:border-t-0',
              workflow || table || (frame.browse && !preview)
                ? 'gap-3 p-4 lg:gap-4 lg:p-6'
                : 'px-4 pt-3 pb-4 lg:scroll-pt-20 lg:px-5 lg:pt-0',
            )}
          >
            {frame.browse && !preview && active ? (
              <StructurePicker
                summary={frame.browse}
                title={active.item.label ?? active.item.node.label}
                dismiss={close}
                select={(preview) => {
                  focusInspector.current = true;
                  setFrame({ ...frame, preview });
                }}
              />
            ) : branch && branches ? (
              <BranchPanel
                key={
                  branch.result.scopeId + branch.result.targetId + (preview ? 'preview' : 'inline')
                }
                lineage={
                  preview?.lineage ?? (choice ? lineage.get(choice.item.node.id) : undefined)
                }
                reveal={preview && choice ? () => showMember(choice.item.node.id) : undefined}
                navigate={choice ? showMember : undefined}
                backToList={
                  frame.browse || frame.checks
                    ? () => {
                        focusInspector.current = true;
                        setFrame({
                          scene,
                          open,
                          anchor,
                          selected,
                          browse: frame.browse,
                          checks: frame.checks,
                        });
                      }
                    : undefined
                }
                branch={branch}
                catalog={branches}
                destination={destination}
                choice={choice}
                hiddenDestinations={hiddenDestinations}
                dismiss={choice || preview ? close : undefined}
                reference={reference}
                revealChanges={
                  active && revealParents.size
                    ? () => {
                        setFrame({
                          ...frame,
                          open: new Set([...open, ...revealParents]),
                          anchor: { id: active.item.node.id, x: active.x, y: active.y },
                        });
                      }
                    : undefined
                }
                selectReference={(value) =>
                  setFrame({
                    ...frame,
                    reference: value,
                    branchSource: undefined,
                    inspectedStep: undefined,
                  })
                }
                source={frame.branchSource}
                stepSource={stepSource}
                inspect={(branchSource) =>
                  setFrame({ ...frame, branchSource, inspectedStep: undefined })
                }
              />
            ) : workflow ? (
              <WorkflowPanel
                workflow={workflow}
                selected={selected}
                site={effect}
                close={close}
                choose={(hit) => {
                  if (narrow) camera.current = { focus: hit.sql.target.node.id };
                  trigger.current =
                    surface.current
                      ?.querySelector<HTMLElement>(
                        '[data-node-id="' + hit.sql.target.node.id + '"]',
                      )
                      ?.parentElement?.querySelector('button') ?? null;
                  setFrame({ ...frame, selected: hit.sql.target.node.id, statement: hit.id });
                  requestAnimationFrame(() =>
                    panel.current?.querySelector('button')?.focus({ preventScroll: true }),
                  );
                }}
              />
            ) : table && access ? (
              <TablePanel
                key={selected}
                title={title}
                table={table}
                access={access}
                method={scene.method}
                statement={frame.statement}
                select={(statement) => {
                  if (narrow) camera.current = {};
                  setFrame({ ...frame, statement });
                }}
                close={close}
                show={
                  scene !== table.scene && scene.data !== access.data
                    ? () => follow(table.scene, table.item.node.id)
                    : undefined
                }
              />
            ) : (
              active &&
              classification && (
                <>
                  <InspectorHeader
                    icon={classification[1]}
                    kind={
                      site
                        ? site.possible
                          ? 'Call site · Possible implementation'
                          : 'Call site'
                        : classification[0]
                    }
                    title={selectionTitle}
                    binding={binding}
                    inspect={() => {
                      setFrame({ ...frame, sourceCollapsed: false });
                      requestAnimationFrame(() =>
                        nodeSource.current?.querySelector('button')?.focus(),
                      );
                    }}
                    close={close}
                    closeLabel={binding ? 'Close inspector' : 'Close selection'}
                  />
                  {!binding && (
                    <p className="text-sm text-muted-foreground">
                      No source excerpt is linked to this node.
                    </p>
                  )}
                  {selectedWorkflow && (
                    <Button
                      ref={next ? undefined : followButton}
                      className="mb-3 self-start"
                      onClick={() => follow(selectedWorkflow.scene)}
                    >
                      Show data access <ArrowRight aria-hidden="true" />
                    </Button>
                  )}
                  {next && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      <Button
                        ref={followButton}
                        onClick={() => follow(next, focus ? callerId : undefined)}
                      >
                        {target ? 'Show callers' : 'Open ' + caller?.method}
                        <ArrowRight aria-hidden="true" />
                      </Button>
                      {target && (
                        <Button
                          ref={toggleButton}
                          variant="outline"
                          aria-pressed={!!focus}
                          onClick={toggle}
                        >
                          {focus ? <X aria-hidden="true" /> : <ScanSearch aria-hidden="true" />}
                          {focus ? 'Clear highlights' : 'Highlight on map'}
                        </Button>
                      )}
                    </div>
                  )}
                  {(focus || (caller && caller.sites.length > 1)) && (
                    <section aria-label="Call sites" className="mb-3 flex flex-col gap-1">
                      {focus && (
                        <h3 className="mb-1 text-sm font-semibold">
                          {rows.length
                            ? 'Direct callers'
                            : 'No known direct callers in this snapshot'}
                        </h3>
                      )}
                      {locations
                        .filter((row) => focus || row.key === selected)
                        .map(({ row, site: hit }, index) => (
                          <Button
                            key={hit.id}
                            variant="ghost"
                            aria-pressed={hit.id === site?.id}
                            className="h-9 justify-between gap-2 rounded-sm border border-border aria-pressed:border-action aria-pressed:bg-action/5 aria-pressed:text-action"
                            onClick={() =>
                              setFrame({
                                ...frame,
                                site: hit.id,
                                exact: false,
                                sourceCollapsed: false,
                              })
                            }
                          >
                            <span className="truncate">
                              {focus ? row.method : 'Call ' + (index + 1)}
                              {focus && !marks?.represented.has(hit.id) ? ' · Off map' : ''}
                            </span>
                            <span className="ms-auto font-mono text-xs">{hit.label}</span>
                            <ChevronRight aria-hidden="true" />
                          </Button>
                        ))}
                      {focus && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Only supported static calls are shown.
                        </p>
                      )}
                    </section>
                  )}
                  {selectedChecks && (
                    <CheckList
                      checks={selectedChecks}
                      selectedId={active.item.node.id}
                      expanded={!!frame.checks}
                      returnTo={frame.checks?.returnTo}
                      toggle={() => setFrame({ ...frame, checks: frame.checks ? undefined : {} })}
                      select={(preview) => {
                        focusInspector.current = true;
                        setFrame({
                          ...frame,
                          preview,
                          checks: { returnTo: preview.branch.result.targetId },
                        });
                      }}
                    />
                  )}
                  {selectedLineage && (
                    <Ancestry key={selected} lineage={selectedLineage} navigate={showMember} />
                  )}
                  {binding && (
                    <div ref={nodeSource} className="shrink-0">
                      <InspectorSource
                        binding={binding}
                        open={!frame.sourceCollapsed}
                        onOpenChange={(open) => setFrame({ ...frame, sourceCollapsed: !open })}
                        readSource={replay}
                        resolveGitHubLink={resolveGitHubLink}
                      >
                        {site?.context && (
                          <Button
                            variant="link"
                            className="px-0"
                            onClick={() => setFrame({ ...frame, exact: !frame.exact })}
                          >
                            {frame.exact ? 'Show surrounding code' : 'Inspect exact call'}
                          </Button>
                        )}
                      </InspectorSource>
                    </div>
                  )}
                </>
              )
            )}
          </aside>
        )}
      </div>
    </main>
  );
}

export function InvestigationMap(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
