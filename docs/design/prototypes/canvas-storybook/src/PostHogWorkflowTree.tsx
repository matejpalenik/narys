import { Fragment, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ChevronRight, CodeXml, Plus, Workflow } from "lucide-react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Button } from "./components/ui/button";
import { layoutExpandableFlow, type ExpandableFlow } from "./expandable-flow";
import { Inspector } from "./Inspector";
import { AlgorithmGraph } from "./narys-repository/Components/AlgorithmGraph";
import type { FlowChildPreview } from "./narys-repository/Components/flow-types";
import type { RevisionSide } from "./RevisionSwitch";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import { postHogMerge, type FlowState, type PostHogFlowDiagram } from "./posthog-purge-review";
import { directWorkflowTree, workflowTree, workflowTreeCallTarget, workflowTreeDiagram, workflowTreePath,
  type WorkflowTreeNode } from "./posthog-workflow-tree";
import "./expandable-workflow.css";
import "./posthog-workflow-tree.css";

type Presentation = "original" | "compact" | "focused" | "direct";
const noExpandedSteps: ReadonlySet<string> = new Set();

export interface DrillDownReview {
  readonly merge: {
    readonly repository: string;
    readonly branch: string;
    readonly id: number;
    readonly url: string;
    readonly commits: Readonly<Record<RevisionSide, string>>;
  };
  readonly tree: WorkflowTreeNode;
  readonly initiallyExpanded: readonly string[];
  readonly diagram: (id: string, side: RevisionSide) => PostHogFlowDiagram | null;
  /** Optional control flow that can unfold inside the selected component. */
  readonly inlineFlow?: (id: string, side: RevisionSide) => ExpandableFlow | undefined;
  readonly target: (id: string, side: RevisionSide, state: FlowState) => string | undefined;
  readonly before: { readonly detail: string; readonly fallback: string };
  readonly focus?: {
    readonly start: string;
    readonly includes: readonly string[];
  };
  readonly handoff?: { readonly scope: string; readonly step: string; readonly action: string };
}

const postHogBefore = {
  detail: "Before the merge, the Team-record deletion activity removed event properties through the Team cascade.",
  fallback: "team-activity",
};
const postHogReview: DrillDownReview = {
  merge: postHogMerge,
  tree: workflowTree,
  initiallyExpanded: ["workflow", "activity", "teams"],
  diagram: workflowTreeDiagram,
  target: workflowTreeCallTarget,
  before: postHogBefore,
};
export const postHogDirectReview: DrillDownReview = {
  ...postHogReview,
  tree: directWorkflowTree,
  initiallyExpanded: ["workflow", "teams"],
  diagram: (id, side) => workflowTreeDiagram(id, side, true),
};

interface BranchProps {
  readonly node: WorkflowTreeNode;
  readonly side: RevisionSide;
  readonly selected: string;
  readonly ancestors: readonly string[];
  readonly expanded: ReadonlySet<string>;
  readonly compact: boolean;
  readonly onSelect: (id: string) => void;
  readonly onToggle: (id: string) => void;
}

function componentName(node: WorkflowTreeNode, compact: boolean) {
  return compact ? node.compactTitle ?? node.title : node.title;
}

function focusedBranch(node: WorkflowTreeNode, included: ReadonlySet<string>): WorkflowTreeNode | null {
  const children = node.children?.flatMap(child => focusedBranch(child, included) ?? []);
  return children?.length || included.has(node.id) ? { ...node, children: children?.length ? children : undefined } : null;
}

function componentCount(node: WorkflowTreeNode): number {
  return (node.symbol ? 1 : 0) + (node.children?.reduce((count, child) => count + componentCount(child), 0) ?? 0);
}

function namedFlow(node: WorkflowTreeNode, side: RevisionSide, diagram: PostHogFlowDiagram, focused: boolean, review: DrillDownReview) {
  const targets = new Map<string, WorkflowTreeNode>();
  for (const state of diagram.states) {
    const target = review.target(node.id, side, state);
    const child = target && workflowTreePath(target, review.tree).at(-1);
    if (child) targets.set(state.id, child);
  }

  const links = new Map<string, readonly { child: WorkflowTreeNode; condition?: string }[]>();
  const linkedCalls = new Set<string>();
  for (const state of diagram.states) {
    if (focused || state.kind !== "decision") continue;
    const branchPreviews = diagram.transitions.flatMap(edge => {
      const child = targets.get(edge.to);
      if (edge.from !== state.id || !edge.label || !child) return [];
      linkedCalls.add(edge.to);
      return [{ child, condition: edge.label }];
    });
    if (branchPreviews.length) links.set(state.id, branchPreviews);
  }
  for (const [step, child] of targets) {
    if (!linkedCalls.has(step)) links.set(step, [{ child }]);
  }
  const states = diagram.states.map(state => {
    const child = targets.get(state.id);
    return child && (focused || linkedCalls.has(state.id)) ? { ...state, title: componentName(child, true) } : state;
  });
  return { diagram: { ...diagram, title: componentName(node, true), states }, links };
}

function activityHandoff(diagram: PostHogFlowDiagram): FlowState | null {
  const [entry, call, exit] = diagram.states;
  const [enterCall, leaveCall] = diagram.transitions;
  if (diagram.states.length !== 3 || diagram.transitions.length !== 2 ||
    entry?.kind !== "entry" || call?.kind !== "call" || exit?.kind !== "return" ||
    enterCall?.from !== entry.id || enterCall.to !== call.id || leaveCall?.from !== call.id || leaveCall.to !== exit.id) return null;
  return {
    ...call,
    title: "Worker handoff",
    detail: "The activity starts a heartbeat context and awaits the worker thread. It passes the team IDs and Temporal’s cancellation check to the worker.",
    sources: [...entry.sources, ...call.sources],
  };
}

function SymbolName({ value }: { readonly value: string }) {
  return <code>{value.split(/(?<=[_.])/).map((text, index) =>
    <Fragment key={index}>{index > 0 && <wbr />}{text}</Fragment>)}</code>;
}

function ComponentBranch(props: BranchProps) {
  const { node, side, selected, ancestors, expanded, compact, onSelect, onToggle } = props;
  const childList = useId();
  const open = expanded.has(node.id);
  const top = node.id === "workflow";
  const missing = side === "before" && node.afterOnly;
  const label = componentName(node, compact);
  const childToggle = node.children && {
    "aria-expanded": open, "aria-controls": childList, onClick: () => onToggle(node.id),
  };
  return <li>
    {node.symbol ? <div className="posthog-tree-row">
      {childToggle ? <Button {...childToggle} variant="ghost" size="icon-sm" type="button" className="posthog-tree-toggle"
        aria-label={`${open ? "Collapse" : "Expand"} ${label}`}>
        <ChevronRight size={15} aria-hidden="true" />
      </Button> : <span className="posthog-tree-indent" />}
      <Button type="button" variant="ghost" className="posthog-tree-select" aria-current={node.id === selected ? "location" : undefined}
        data-ancestor={ancestors.includes(node.id) || undefined} data-tree-focus={`item-${node.id}`}
        title={compact ? `${label} · ${node.symbol}${missing ? " · Added in this merge" : ""}` : undefined} onClick={() => onSelect(node.id)}>
        {top ? <Workflow size={17} aria-hidden="true" /> : missing && compact
          ? <Plus size={14} role="img" aria-label="Added in this merge" /> : <CodeXml size={14} aria-hidden="true" />}
        <span className="posthog-tree-item-name">
          <strong>{top && !compact ? <SymbolName value={node.symbol} /> : label}</strong>
          {!compact && (top ? <small>{node.title}</small> : <SymbolName value={node.symbol} />)}
          {missing && !compact && <small>Added in this merge</small>}
        </span>
      </Button>
    </div> : <Button {...childToggle} variant="ghost" type="button" className="posthog-tree-context">
      <ChevronRight size={15} aria-hidden="true" />{node.title}<span>{node.children?.length}</span>
    </Button>}
    {node.children && <ul id={childList} className="posthog-tree-children" hidden={!open}>
      {node.children.map(child => <ComponentBranch key={child.id} {...props} node={child} />)}
    </ul>}
  </li>;
}

export function PostHogWorkflowTree({ presentation = "original" }: { readonly presentation?: Presentation }) {
  return <WorkflowTreeReview review={presentation === "direct" ? postHogDirectReview : postHogReview} presentation={presentation} />;
}

export function WorkflowTreeReview({ review, presentation = "direct" }: { readonly review: DrillDownReview; readonly presentation?: Presentation }) {
  const compact = presentation !== "original";
  const direct = presentation === "direct";
  const focused = presentation === "focused" || direct;
  const { tree, merge, focus, handoff: boundary } = review;
  const [side, setSide] = useState<RevisionSide>("after");
  const [selected, setSelected] = useState(focus?.start ?? tree.id);
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(review.initiallyExpanded));
  const [inlineExpansions, setInlineExpansions] = useState<Readonly<Record<string, ReadonlySet<string> | undefined>>>({});
  const [selections, setSelections] = useState<Readonly<Record<string, string | undefined>>>({});
  const root = useRef<HTMLElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const canvasReturns = useRef(new Map<string, { from: string; side: RevisionSide; focus: string; restoreRevision: boolean }>());
  const path = workflowTreePath(selected, tree);
  const node = path.at(-1) ?? tree;
  const parent = path.filter(entry => entry.symbol).at(-2);
  const displayedTree = focus && !showAll ? focusedBranch(tree, new Set([...focus.includes, selected])) ?? tree : tree;
  const canvasOrigin = canvasReturns.current.get(selected);
  const origin = canvasOrigin?.restoreRevision ? workflowTreePath(canvasOrigin.from, tree).at(-1) : null;
  const backNode = origin ?? parent;
  const diagram = useMemo(() => review.diagram(selected, side), [selected, side, review]);
  const inlineFlow = useMemo(() => review.inlineFlow?.(selected, side), [review, selected, side]);
  const expandedSteps = inlineExpansions[selected] ?? noExpandedSteps;
  const inlineLayout = useMemo(() => inlineFlow && layoutExpandableFlow(inlineFlow, expandedSteps, node.title, 32),
    [expandedSteps, inlineFlow, node.title]);
  const namedView = useMemo(() => compact && diagram ? namedFlow(node, side, diagram, focused, review) : null,
    [compact, diagram, focused, node, side, review]);
  const visibleDiagram = inlineLayout?.diagram ?? namedView?.diagram ?? diagram;
  const handoff = useMemo(() => presentation === "focused" && selected === "activity" && diagram ? activityHandoff(diagram) : null,
    [diagram, presentation, selected]);
  const selectedStep = visibleDiagram?.states.find(state => state.id === selections[selected]);
  const step = handoff && selectedStep?.id === handoff.id ? handoff : selectedStep;
  const callTarget = step && review.target(selected, side, step);
  const receiver = callTarget ? workflowTreePath(callTarget, tree).at(-1) : null;
  const beforeFallback = workflowTreePath(review.before.fallback, tree).at(-1);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    const workspace = root.current;
    if (!workspace) return;
    const focusControl = () => {
      const control = workspace.querySelector<HTMLElement>(`[data-tree-focus="${target}"], [data-flow-step="${target}"], [data-flow-preview="${target}"], [data-flow-open="${target}"]`);
      control?.focus();
      return Boolean(control);
    };
    if (focusControl()) return;
    if (target.includes(":")) {
      const observer = new MutationObserver(() => { if (focusControl()) observer.disconnect(); });
      observer.observe(workspace, { childList: true, subtree: true });
      return () => observer.disconnect();
    }
    workspace.querySelector<HTMLElement>("[data-tree-focus=title]")?.focus();
  }, [selected, selections, side, step]);

  const show = useCallback((id: string, focus?: string) => {
    const route = workflowTreePath(id, tree);
    if (!route.at(-1)?.symbol || selected === id) return;
    pendingFocus.current = focus ?? null;
    setExpanded(previous => new Set([...previous, ...route.slice(0, -1).map(item => item.id)]));
    setSelected(id);
  }, [selected, tree]);

  const canvasLinks = useMemo(() => {
    const previews = new Map<string, readonly FlowChildPreview[]>();
    const drilldowns = new Map<string, FlowChildPreview>();
    for (const [stepId, links] of namedView?.links ?? []) {
      const action = boundary?.scope === selected && boundary.step === stepId ? boundary.action : undefined;
      const controls = links.map(({ child, condition }) => ({
        id: child.id, label: componentName(child, true), condition, action,
        onOpen: () => {
          canvasReturns.current.set(child.id, {
            from: selected, side, focus: `${stepId}:${child.id}`, restoreRevision: Boolean(focus || action),
          });
          show(child.id, "title");
        },
      }));
      const [first] = controls;
      if (focused && first) drilldowns.set(stepId, first);
      else previews.set(stepId, controls);
    }
    for (const step of inlineLayout?.controls ?? []) {
      drilldowns.set(step.id, {
        id: step.id, label: step.title, expanded: expandedSteps.has(step.id),
        onOpen: () => setInlineExpansions(previous => {
          const next = new Set(previous[selected]);
          if (next.has(step.id)) next.delete(step.id);
          else next.add(step.id);
          return { ...previous, [selected]: next };
        }),
      });
    }
    return { previews, drilldowns };
  }, [boundary, expandedSteps, focus, focused, inlineLayout, namedView, selected, side, show]);
  const handoffLink = handoff ? canvasLinks.drilldowns.get(handoff.id) : undefined;

  function openFromTree(id: string, focus?: string) {
    canvasReturns.current.delete(id);
    show(id, focus);
  }

  function back() {
    if (origin && canvasOrigin) {
      setSide(canvasOrigin.side);
      show(origin.id, canvasOrigin.focus);
      return;
    }
    if (!parent) return;
    if (canvasOrigin?.from === parent.id && canvasOrigin.side === side) {
      show(parent.id, canvasOrigin.focus);
      return;
    }
    const parentStep = review.diagram(parent.id, side)?.states.find(state => state.id === selections[parent.id]);
    const restoresCall = parentStep && review.target(parent.id, side, parentStep) === selected;
    const focus = parentStep && restoresCall ? focused ? `${parentStep.id}:${selected}` : "drill" : `item-${parent.id}`;
    show(parent.id, focus);
  }

  function selectStep(next: FlowState) {
    pendingFocus.current = "evidence";
    setSelections(previous => ({ ...previous, [selected]: next.id }));
  }

  function closeSource() {
    pendingFocus.current = step?.id ?? "title";
    setSelections(previous => ({ ...previous, [selected]: undefined }));
  }

  return <main className="narys posthog-review posthog-workflow-tree" data-direction="light" data-look="carbon" data-schematic
    data-compact-tree={compact || undefined}
    aria-label={`${merge.repository} workflow component tree`} ref={root} onKeyDown={event => {
      if (event.key === "Escape") {
        if (step) closeSource();
        else back();
      }
    }}>
    <WorkspaceProjectBar repository={merge.repository} branch={merge.branch}
      actions={<Button asChild variant="outline" size="sm"><a href={merge.url} target="_blank" rel="noreferrer">Open PR on GitHub</a></Button>} />
    <WalkthroughNavigation levels={path.filter(entry => focus || entry.symbol).map(entry => ({
      id: entry.id, label: entry.id === "workflow" && !compact ? "DeleteTeamsDataWorkflow" : componentName(entry, compact),
      title: componentName(entry, compact), kind: "components",
    }))}
      contextLevels={focus ? path.filter(entry => !entry.symbol).map(entry => entry.id) : undefined}
      mergeId={merge.id} side={side} revisions={merge.commits}
      backLabel={backNode ? `Back to ${componentName(backNode, compact)}` : undefined} onBack={back} onLevel={id => show(id, "title")} onSide={setSide} />
    <div className="posthog-tree-layout">
      <nav className="posthog-tree-nav" aria-label="Workflow component tree">
        <h2>{focus ? "App Router components" : "Workflow components"}</h2>
        {focus && <div className="next-review-tree-filter">
          <div role="group" aria-label="Component tree scope">
            <Button variant="ghost" size="sm" type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>PR focus</Button>
            <Button variant="ghost" size="sm" type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>All components</Button>
          </div>
          <small>{componentCount(displayedTree)} of {componentCount(tree)} components</small>
        </div>}
        <ul className="posthog-tree-root">
          <ComponentBranch node={displayedTree} side={side} selected={selected}
            ancestors={path.slice(0, -1).map(entry => entry.id)} expanded={expanded} compact={compact} onSelect={openFromTree}
            onToggle={id => setExpanded(previous => previous.has(id)
              ? new Set([...previous].filter(entry => entry !== id)) : new Set([...previous, id]))} />
        </ul>
      </nav>
      <div className={`stage posthog-stage posthog-tree-stage${inlineLayout ? " expandable-workflow-stage" : ""}`}
        data-inspector={Boolean(step) || undefined}>
        <header className="posthog-heading">
          <h1 data-tree-focus="title" tabIndex={-1}>{compact ? componentName(node, compact) : diagram?.title ?? node.title}</h1>
          {node.symbol && <SymbolName value={selected === "workflow" ? "DeleteTeamsDataWorkflow.run" : node.symbol} />}
          {diagram && !handoffLink && <p>{diagram.summary}</p>}
        </header>
        {handoff && handoffLink ? <section className="posthog-worker-handoff" aria-label={handoff.title}>
          <div className="posthog-worker-handoff-description">
            <h2>{handoff.title}</h2>
            <p>{handoff.detail}</p>
          </div>
          <Button variant="outline" type="button" className="posthog-worker-handoff-target"
            data-flow-open={`${handoff.id}:${handoffLink.id}`} aria-label={`Open ${handoffLink.label}`} onClick={handoffLink.onOpen}>
            <CodeXml size={16} aria-hidden="true" />{handoffLink.label}<ArrowDownRight size={16} aria-hidden="true" />
          </Button>
          <Button variant="ghost" type="button" className="posthog-worker-handoff-source" data-flow-step={handoff.id}
            aria-pressed={step?.id === handoff.id} onClick={() => selectStep(handoff)}>Inspect handoff source</Button>
        </section> : visibleDiagram ? <AlgorithmGraph key={`${selected}-${side}`} diagram={visibleDiagram} selected={step?.id}
          onSelect={selectStep} childPreviews={canvasLinks.previews} drilldowns={canvasLinks.drilldowns} regions={inlineLayout?.regions} />
          : <section className="posthog-tree-unavailable" aria-label="Availability at this revision">
            <h2>Added in PR #{merge.id}</h2>
            <p>{review.before.detail}</p>
            {beforeFallback && <Button type="button" onClick={() => openFromTree(beforeFallback.id, "title")}>
              Open {componentName(beforeFallback, compact)} <ArrowDownRight size={16} aria-hidden="true" />
            </Button>}
          </section>}
        {step && <Inspector title={step.title} onDismiss={closeSource} titleRef={element => {
          if (element) element.dataset.treeFocus = "evidence";
        }} leading={<span className="inspector-category">Pinned source</span>}>
          <div className="detail-section"><p>{step.detail}</p></div>
          {receiver && !focused && <div className="detail-section posthog-tree-drill">
            <Button type="button" data-tree-focus="drill" onClick={() => openFromTree(receiver.id, "title")}>
              Open {componentName(receiver, compact)} <ArrowDownRight size={16} aria-hidden="true" />
            </Button>
          </div>}
          <EvidenceDisclosure key={`${selected}-${side}-${step.id}`} revision={merge.commits[side]}
            evidence={{ kind: "available", excerpts: step.sources, expanded: true }} />
        </Inspector>}
      </div>
    </div>
  </main>;
}
