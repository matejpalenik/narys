import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import type { Viewport } from "@xyflow/react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Button } from "./components/ui/button";
import { ExpandableCodeMap } from "./ExpandableCodeMap";
import { layoutExpandableFlow, type ExpandableFlow, type ExpandableLayout, type ExpandableState } from "./expandable-flow";
import { Inspector } from "./Inspector";
import { AlgorithmGraph, type FlowChildPreview, type FlowViewportTarget } from "./PostHogPurgeReview";
import type { DrillDownReview } from "./PostHogWorkflowTree";
import type { FlowTransition } from "./posthog-purge-review";
import type { RepositoryIndex } from "./RepositoryFileIndex";
import type { RevisionSide } from "./RevisionSwitch";
import type { InlineSourceNavigation } from "./source-navigation";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import { drawRelationships, type WorkflowRelationship, type WorkflowRelationships } from "./workflow-relationships";
import "./expandable-workflow.css";

interface ExpandableWorkflowCanvasProps {
  readonly merge?: DrillDownReview["merge"];
  readonly snapshot?: { readonly repository: string; readonly revision: string; readonly url: string };
  readonly title: string;
  readonly section: string;
  readonly summary?: Record<RevisionSide, string>;
  readonly hideHeading?: boolean;
  readonly projectActions?: ReactNode;
  readonly emptyState?: ReactNode;
  readonly workflow: (side: RevisionSide) => ExpandableFlow;
  readonly initiallyExpanded?: readonly string[];
  readonly codeMap?: boolean;
  readonly nodeFocus?: boolean;
  readonly repositoryIndex?: RepositoryIndex;
  readonly handoffNavigation?: boolean;
  readonly canvasLayout?: (flow: ExpandableFlow, expanded: ReadonlySet<string>, title: string) => ExpandableLayout;
  readonly keepOverviewOnComponentToggle?: boolean;
  readonly preserveViewportOnToggle?: boolean;
  readonly fitOverview?: boolean;
  readonly movableNodes?: boolean;
  readonly sourceNavigation?: InlineSourceNavigation;
  readonly relationships?: WorkflowRelationships;
}

interface HandoffReturn {
  readonly side: RevisionSide;
  readonly expanded: ReadonlySet<string>;
  readonly selection: string | null;
  readonly location: string | null;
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
  const handoffs = flow.transitions.filter(edge => edge.handoff);
  for (const state of flow.states) {
    if (state.body) handoffs.push(...collectHandoffs(state.body));
  }
  return handoffs;
}

export function ExpandableWorkflowCanvas({ merge, snapshot, title, section, summary, hideHeading = false, projectActions, emptyState, workflow, initiallyExpanded,
  codeMap = false, nodeFocus = false, repositoryIndex,
  handoffNavigation = false, canvasLayout = layoutExpandableFlow, keepOverviewOnComponentToggle = false,
  preserveViewportOnToggle = false, fitOverview = false, movableNodes = false, sourceNavigation, relationships }: ExpandableWorkflowCanvasProps) {
  const [side, setSide] = useState<RevisionSide>("after");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initiallyExpanded));
  const [selection, setSelection] = useState<string | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [viewportTarget, setViewportTarget] = useState<FlowViewportTarget>();
  const [returns, setReturns] = useState<readonly HandoffReturn[]>([]);
  const workspace = useRef<HTMLElement>(null);
  const viewportReader = useRef<(() => Viewport) | null>(null);
  const focusOnInspect = useRef(false);
  const handoffFocus = useRef<string | null>(null);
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
  const handoffs = useMemo(() => handoffNavigation ? collectHandoffs(flow) : [], [flow, handoffNavigation]);
  const { diagram, regions, controls } = useMemo(() => canvasLayout(flow, expanded, title), [canvasLayout, expanded, flow, title]);
  const graphDiagram = useMemo(() => relationships?.mode === "arrows" && sourceNavigation
    ? drawRelationships(diagram, relationships.items, sourceNavigation) : diagram, [diagram, relationships, sourceNavigation]);
  const focused = focus && graphDiagram.states.some(state => state.id === focus) ? focus : null;
  const evidence = diagram.states.find(state => state.id === selection);
  const revision = merge?.commits[side] ?? snapshot?.revision;
  const path = location ? sourceNavigation?.pathTo(location) ?? (handoffNavigation ? pathToStep(flow.states, location) : []) : [];
  const displayedPath = sourceNavigation && path.length > 5 ? [path[0], ...path.slice(-3)] : path;
  const owner = handoffNavigation ? path[0]?.kindLabel?.split(" · ")[0] : undefined;
  const nextHandoff = handoffs.find(edge => path.some(step => step.id === edge.from))?.handoff;
  const previous = returns.at(-1);
  const inspectedLinks = evidence && sourceNavigation
    ? sourceNavigation.links.get(evidence.id) ?? (sourceNavigation.fileTarget === "component" ? [] : evidence.sources.flatMap(source => {
      const target = sourceNavigation.fileIds.get(source.path);
      return target && target !== evidence.id ? [{ target, label: source.path }] : [];
    }))
    : [];
  const markLocation = useCallback((id: string, jump: boolean) => {
    setLocation(id);
    setViewportTarget(jump ? { id, keepZoom: Boolean(sourceNavigation) } : undefined);
  }, [sourceNavigation]);
  const toggle = useCallback((id: string, jump: boolean) => {
    if (sourceNavigation && !jump && !preserveViewportOnToggle) {
      const position = diagram.states.find(state => state.id === id);
      const viewport = viewportReader.current?.();
      setLocation(id);
      setViewportTarget(position && viewport ? { id, anchor: { x: position.x, y: position.y, viewport } } : undefined);
    }
    setExpanded(current => {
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
    const preferOverview = keepOverviewOnComponentToggle && flow.states.some(state => state.id === id);
    if (preferOverview) {
      setLocation(id);
      setViewportTarget({ id, preferOverview: true });
    } else {
      markLocation(id, jump);
    }
  }, [codeMap, diagram, flow.states, keepOverviewOnComponentToggle, markLocation, preserveViewportOnToggle, sourceNavigation]);
  const drilldowns = useMemo(() => new Map<string, FlowChildPreview>(controls.map(state => [state.id, {
    id: state.id, label: state.title, expanded: expanded.has(state.id),
    onOpen: () => toggle(state.id, !sourceNavigation && canvasLayout !== layoutExpandableFlow),
  }])), [canvasLayout, controls, expanded, sourceNavigation, toggle]);

  useLayoutEffect(() => {
    if (!focusOnInspect.current) return;
    workspace.current?.querySelector<HTMLElement>("[data-workflow-inspector]")?.focus({ preventScroll: true });
    focusOnInspect.current = false;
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
    const observer = new MutationObserver(() => { if (restoreFocus()) observer.disconnect(); });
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

  function focusNode(id: string) {
    if (focused === id) {
      clearFocus();
      return;
    }
    setFocus(id);
    setLocation(id);
    setSelection(null);
    setViewportTarget({ id, neighborhood: true });
  }

  function returnToOverview() {
    setExpanded(new Set());
    setSelection(null);
    setLocation(null);
    setFocus(null);
    if (sourceNavigation) setReturns([]);
    setViewportTarget(sourceNavigation && !fitOverview ? { overview: true } : { fit: true });
  }

  function openSource(id: string, fromLink = false, control = `source-${id}`, label = path.at(-1)?.title ?? "source") {
    const destination = sourceNavigation?.pathTo(id);
    if (!destination?.length) return;
    const viewport = viewportReader.current?.();
    if (fromLink && viewport) {
      setReturns(current => [...current, {
        side, expanded, selection, location, viewport,
        control, label,
      }]);
    }
    setExpanded(current => new Set([...current, ...destination.filter(step => step.body).map(step => step.id)]));
    handoffFocus.current = `[data-flow-open="${CSS.escape(id + ":" + id)}"], [data-flow-step="${CSS.escape(id)}"]`;
    locate(id);
  }

  function followRelationship(relation: WorkflowRelationship, from: "inline" | "edge") {
    openSource(relation.open, true, `${from}-${relation.id}`, sourceNavigation?.pathTo(relation.from).at(-1)?.title);
  }

  const inlineReferences = new Map<string, FlowChildPreview>();
  if (relationships && relationships.mode !== "arrows") {
    for (const relation of relationships.items) {
      const path = relationships.mode === "inline-toggle" ? pathToStep(flow.states, relation.open) : [];
      const destination = path.at(-1);
      const target = path.filter(step => step.body);
      inlineReferences.set(relation.from, {
        id: relation.id, label: relation.destination, condition: relation.label, control: `inline-${relation.id}`,
        expanded: destination?.body ? target.every(step => expanded.has(step.id)) : undefined,
        onOpen: destination ? () => {
          setExpanded(current => {
            const next = new Set(current);
            if (destination.body && target.every(step => current.has(step.id))) next.delete(relation.open);
            else target.forEach(step => next.add(step.id));
            return next;
          });
          if (destination.body) setViewportTarget(undefined);
          else {
            setSelection(null);
            markLocation(destination.id, false);
          }
        } : () => followRelationship(relation, "inline"),
      });
    }
  }

  function followHandoff(id: string, source: "edge" | "path") {
    const handoff = handoffs.find(edge => edge.handoff?.id === id);
    const viewport = viewportReader.current?.();
    if (!handoff || !viewport) return;
    const target = pathToStep(flow.states, handoff.to);
    if (!target.length) return;
    const label = path.at(-1)?.title ?? "overview";
    setReturns(current => [...current, { side, expanded, selection, location, viewport, control: `${source}-${id}`, label }]);
    setExpanded(current => new Set([...current, ...target.filter(step => step.body).map(step => step.id)]));
    handoffFocus.current = `[data-flow-open="${handoff.to}:${handoff.to}"], [data-flow-step="${handoff.to}"]`;
    locate(handoff.to);
  }

  function goBack() {
    if (!previous) return;
    handoffFocus.current = `[data-handoff-control="${CSS.escape(previous.control)}"]`;
    setReturns(current => current.slice(0, -1));
    setSide(previous.side);
    setExpanded(previous.expanded);
    setSelection(previous.selection);
    setLocation(previous.location);
    setViewportTarget({ viewport: previous.viewport });
  }

  function closeSource() {
    if (selection) workspace.current?.querySelector<HTMLElement>(`[data-flow-step="${selection}"]`)?.focus({ preventScroll: true });
    setSelection(null);
  }

  const backButton = previous && <Button type="button" variant="outline" size="sm" className="workflow-back"
    aria-label={`Back to ${previous.label}`} onClick={goBack}>
    <ArrowLeft size={15} aria-hidden="true" />Back
  </Button>;
  const followButton = nextHandoff && <Button type="button" variant="outline" size="sm" className="workflow-follow"
    data-handoff-control={`path-${nextHandoff.id}`} onClick={() => followHandoff(nextHandoff.id, "path")}>
    {nextHandoff.action}<ArrowRight size={14} aria-hidden="true" />
  </Button>;
  const clearFocusButton = focused && <Button type="button" variant="outline" size="sm" onClick={clearFocus}>Clear focus</Button>;
  const stage = <div className="stage posthog-stage expandable-workflow-stage" data-inspector={Boolean(evidence) || undefined}
    data-hide-heading={hideHeading || undefined}
    data-source-navigation={Boolean(sourceNavigation) || undefined}
    data-handoff-navigation={handoffNavigation || undefined}>
      {!hideHeading && <header className="posthog-heading">
        <h1>{title}</h1>
        {summary && <p>{summary[side]}</p>}
        {clearFocusButton}
        {(handoffNavigation || sourceNavigation) && <nav className="workflow-location" aria-label="Current canvas location"
          title={sourceNavigation ? path.map(step => step.title).join(" › ") : undefined}>
          {backButton}
          <ol>
            {owner && <li className="workflow-location-owner">{owner}</li>}
            {displayedPath.length ? displayedPath.map((step, index) => <li key={step.id}>
              {(owner || index > 0) && <ChevronRight size={13} aria-hidden="true" />}
              {index === 1 && displayedPath !== path && <span aria-hidden="true">…</span>}
              {index === displayedPath.length - 1 ? <span aria-current="location">{step.title}</span>
                : <Button type="button" variant="ghost" size="sm" onClick={() => locate(step.id)}>{step.title}</Button>}
            </li>) : <li aria-current="location">Overview</li>}
          </ol>
          {followButton}
        </nav>}
      </header>}
      {emptyState ?? <AlgorithmGraph diagram={graphDiagram} selected={evidence?.id} regions={regions} drilldowns={drilldowns} preserveViewport movableParents={movableParents}
        actions={hideHeading && (clearFocusButton || backButton || followButton) ? <>{clearFocusButton}{backButton}{followButton}</> : undefined}
        inlineReferences={inlineReferences.size ? inlineReferences : undefined}
        located={focused ?? location ?? undefined} focused={focused ?? undefined} viewportTarget={viewportTarget}
        onFocusNode={nodeFocus ? focusNode : undefined} onPaneClick={focused ? clearFocus : undefined}
        viewportReader={handoffNavigation || sourceNavigation ? viewportReader : undefined}
        readableOverview={Boolean(sourceNavigation) && !fitOverview}
        onFollowHandoff={handoffNavigation || relationships?.mode === "arrows" ? id => {
          const relation = relationships?.items.find(item => item.id === id);
          if (relation) followRelationship(relation, "edge");
          else if (handoffNavigation) followHandoff(id, "edge");
        } : undefined}
        onSelect={state => {
          if (codeMap) markLocation(state.id, true);
          if (state.id === selection) {
            workspace.current?.querySelector<HTMLElement>("[data-workflow-inspector]")?.focus({ preventScroll: true });
          } else {
            focusOnInspect.current = true;
            setSelection(state.id);
          }
        }} />}
      {evidence && <Inspector title={evidence.title} onDismiss={closeSource} titleRef={element => {
        if (element) element.dataset.workflowInspector = "";
      }} leading={<span className="inspector-category">{revision ? "Pinned source" : "Illustrative source"}</span>}>
        <div className="detail-section"><p>{evidence.detail}</p></div>
        {inspectedLinks.length > 0 && <section className="detail-section source-navigation-links">
          <h3>On this canvas</h3>
          {[...new Map(inspectedLinks.map(link => [link.target, link])).values()].map(link =>
            <Button type="button" variant="outline" size="sm" key={link.target} data-handoff-control={`source-${link.target}`}
              onClick={() => openSource(link.target, true)}>{link.label}<ArrowRight size={14} aria-hidden="true" /></Button>)}
        </section>}
        {revision ? <EvidenceDisclosure key={`${revision}-${evidence.id}`} revision={revision}
          evidence={{ kind: "available", excerpts: evidence.sources, expanded: true }} />
          : <div className="detail-section source-excerpts"><code>{evidence.sources[0].path}</code><pre>{evidence.sources[0].code}</pre></div>}
      </Inspector>}
    </div>;

  return <main className="narys posthog-review" data-direction="light" data-look="carbon" data-schematic
    data-source-navigation={Boolean(sourceNavigation) || undefined}
    ref={workspace} aria-label={`${title} expandable canvas`} onKeyDown={event => {
      if (event.key !== "Escape") return;
      if (evidence) closeSource();
      else if (focused) clearFocus();
    }}>
    <WorkspaceProjectBar repository={merge?.repository ?? snapshot?.repository ?? "Illustrative system"} branch={merge?.branch}
      actions={merge ? <Button asChild variant="outline" size="sm"><a href={merge.url} target="_blank" rel="noreferrer">Open PR on GitHub</a></Button>
        : (snapshot || projectActions) && <>{projectActions}{snapshot && <Button asChild variant="outline" size="sm"><a href={snapshot.url} target="_blank" rel="noreferrer">Source at {snapshot.revision.slice(0, 7)}</a></Button>}</>} />
    {merge && <WalkthroughNavigation levels={[{ id: "overview", label: section, title: section, kind: "overview" }]}
      mergeId={merge.id} side={side} revisions={merge.commits} onBack={() => {}} onLevel={() => {}} onSide={next => {
        if (next === side) return;
        setSide(next);
        setViewportTarget(location ? { id: location } : undefined);
      }} />}
    {codeMap ? <div className="expandable-with-code-map">
      <ExpandableCodeMap states={flow.states} repository={repositoryIndex} inventoryOnly={Boolean(emptyState)} expanded={expanded} active={location ?? undefined} onToggle={id => toggle(id, true)}
        focused={nodeFocus ? focused : undefined}
        onLocate={nodeFocus ? focusNode : locate} onOverview={repositoryIndex && !emptyState ? returnToOverview : undefined}
        sourceNavigation={sourceNavigation} onOpenSource={sourceNavigation ? openSource : undefined} />
      {stage}
    </div> : stage}
  </main>;
}
