import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Database, PanelLeft, SquareCode, Workflow } from "lucide-react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Button } from "./components/ui/button";
import { Inspector } from "./Inspector";
import { AlgorithmGraph } from "./narys-repository/Components/AlgorithmGraph";
import type { RevisionSide } from "./RevisionSwitch";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import { postHogCodeFlows, postHogHandoffs, postHogHandoffTargets, postHogMerge, postHogPartGroups, postHogParts,
  type Explanation, type PostHogFlowId, type PostHogHandoffId, type PostHogPartId } from "./posthog-purge-review";
import type { WorkspaceScope } from "./workspace-model";
import "./posthog-component-navigation.css";

type Presentation = "source-first" | "readable-first" | "inventory";
type Location = { kind: "overview" } | { kind: "part"; id: PostHogPartId } |
  { kind: "handoff"; from: PostHogHandoffId } | { kind: "flow"; trace: PostHogFlowId };
type Visit = { location: Location; opener?: string; returnStep?: string };
type OpenSource = { explanation: Explanation; opener: string; flowStep?: string };
type Part = (typeof postHogParts)[RevisionSide][PostHogPartId];

const system: WorkspaceScope = { id: "overview", label: "System overview", title: "System overview", kind: "overview" };
const implementation: WorkspaceScope = { id: "flow", label: "Control flow", title: "Control flow", kind: "implementation" };
const startingVisit: Visit = { location: { kind: "overview" } };
const focusTitle = "title";
const groupIcons = { workflow: Workflow, cleanup: SquareCode, database: Database };
const flowOwners = { workflow: "workflow", activity: "activity", teams: "activity", purge: "purge" } as const;

function SourceName({ symbol }: { readonly symbol: string }) {
  return <code>{symbol.split(/(?<=_)/).map((word, index) =>
    <Fragment key={index}>{index > 0 && <wbr />}{word}</Fragment>)}</code>;
}

function PartName({ part, sourceFirst }: { readonly part: Part; readonly sourceFirst: boolean }) {
  return <span className="posthog-part-name">
    <strong>{sourceFirst ? <SourceName symbol={part.symbol} /> : part.title}</strong>
    {!sourceFirst && <SourceName symbol={part.symbol} />}
    <small>{part.caption}</small>
  </span>;
}

export function PostHogComponentNavigation({ presentation }: { readonly presentation: Presentation }) {
  const [side, setSide] = useState<RevisionSide>("after");
  const [inventoryOpen, setInventoryOpen] = useState(presentation === "inventory");
  const [visits, setVisits] = useState<readonly Visit[]>([startingVisit]);
  const [source, setSource] = useState<OpenSource | null>(null);
  const root = useRef<HTMLElement>(null);
  const nextFocus = useRef<string | null>(null);
  const current = visits.at(-1) ?? startingVisit;
  const { location } = current;
  const parts = postHogParts[side];
  const handoffs = postHogHandoffs[side];
  const sourceFirst = presentation === "source-first";
  const enhanced = presentation === "readable-first";
  const trace = location.kind === "flow" ? location.trace : null;
  const diagram = trace ? postHogCodeFlows[trace][side] : null;
  const codeSymbol = trace === "teams" ? "_delete_event_properties_for_teams"
    : trace === "workflow" ? "DeleteTeamsDataWorkflow.run"
      : trace ? parts[flowOwners[trace]].symbol : null;
  const drill = enhanced ? diagram?.states.find(state => state.id === source?.flowStep)?.opens : undefined;
  const active = location.kind === "part" ? location.id : location.kind === "handoff" ? location.from :
    trace ? flowOwners[trace] : null;
  const partFlow = location.kind === "part" && location.id !== "database" && (enhanced || location.id === "purge")
    ? location.id : null;
  const component = active ? parts[active] : null;
  const name = (id: PostHogPartId) => sourceFirst ? parts[id].symbol : parts[id].title;
  const levels: WorkspaceScope[] = [system];
  if (active && component) levels.push({ id: active, label: name(active), title: name(active), kind: "components" });
  if (trace) levels.push(trace === "teams" ? { ...implementation, label: "Per-team loop" } : implementation);

  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    const element = root.current?.querySelector<HTMLElement>(`[data-posthog-focus="${target}"]`);
    const fallback = element?.closest("[hidden]") ? "inventory-toggle" : focusTitle;
    if (element && !element.closest("[hidden]")) element.focus();
    else root.current?.querySelector<HTMLElement>(`[data-posthog-focus="${fallback}"]`)?.focus();
    nextFocus.current = null;
  }, [location, source]);

  function open(destination: Location, opener: string, returnStep?: string) {
    nextFocus.current = focusTitle;
    setSource(null);
    setVisits(previous => [...previous, { location: destination, opener, returnStep }]);
  }

  function back() {
    if (visits.length < 2) return;
    nextFocus.current = current.opener ?? focusTitle;
    const previous = visits.at(-2)?.location;
    const step = current.returnStep && previous?.kind === "flow"
      ? postHogCodeFlows[previous.trace][side]?.states.find(state => state.id === current.returnStep) : null;
    setSource(step ? { explanation: step, opener: `flow-${step.id}`, flowStep: step.id } : null);
    setVisits(previous => previous.slice(0, -1));
  }

  function openLevel(id: string) {
    if (id === "overview") {
      nextFocus.current = visits[1]?.opener ?? focusTitle;
      setSource(null);
      setVisits([startingVisit]);
      return;
    }
    if (!active) return;
    const previous = visits.at(-2)?.location;
    if (previous?.kind === "part" && previous.id === active) back();
    else {
      nextFocus.current = focusTitle;
      setSource(null);
      setVisits(history => [...history.slice(0, -1), { location: { kind: "part", id: active }, opener: current.opener }]);
    }
  }

  function inspect(explanation: Explanation, opener: string, flowStep?: string) {
    nextFocus.current = "source-title";
    setSource({ explanation, opener, flowStep });
  }

  function closeSource() {
    nextFocus.current = source?.opener ?? focusTitle;
    setSource(null);
  }

  const summary = side === "after"
    ? "A dedicated activity deletes event properties in batches before team-record deletion."
    : "Team-record deletion also removes event properties through the Django cascade.";
  const outgoing = active && active !== "database" ? active : null;

  return <main className="narys posthog-review posthog-part-review" data-direction="light" data-look="carbon" data-schematic
    data-presentation={presentation} ref={root} aria-label="PostHog component navigation"
    onKeyDown={event => {
      if (event.key === "Escape" && (source || current.opener)) {
        event.preventDefault();
        if (source) closeSource();
        else back();
      }
    }}>
    <WorkspaceProjectBar repository={postHogMerge.repository} branch={postHogMerge.branch}
      actions={<>
        {enhanced && <Button variant="outline" size="sm" type="button" aria-expanded={inventoryOpen}
          aria-controls="posthog-component-inventory" data-posthog-focus="inventory-toggle" onClick={() => setInventoryOpen(open => !open)}>
          <PanelLeft size={16} aria-hidden="true" />Components
        </Button>}
        <Button asChild variant="outline" size="sm"><a href={postHogMerge.url} target="_blank" rel="noreferrer">Open PR on GitHub</a></Button>
      </>} />
    <WalkthroughNavigation levels={levels} handoff={location.kind === "handoff" ? "Handoff" : undefined}
      mergeId={postHogMerge.id} revisions={postHogMerge.commits} side={side}
      backLabel={current.opener ? "Go back" : undefined} onBack={back} onLevel={openLevel}
      onSide={next => {
        if (next !== side) {
          setSide(next);
          const step = trace && source?.flowStep
            ? postHogCodeFlows[trace][next]?.states.find(item => item.id === source.flowStep) : null;
          setSource(step && source ? { ...source, explanation: step } : null);
        }
      }} />
    <div className="posthog-part-body" data-sidebar={inventoryOpen || undefined}>
      {!sourceFirst && <nav id="posthog-component-inventory" className="posthog-part-inventory" aria-label="Component inventory" hidden={!inventoryOpen}>
        <h2>Components</h2>
        {postHogPartGroups.map(group => <details key={group.id} open>
          <summary><ChevronDown size={14} aria-hidden="true" />{group.title}</summary>
          <ul>{group.parts.map(id => <li key={id}>
            <Button type="button" variant="ghost" aria-current={active === id ? "location" : undefined}
              data-posthog-focus={`inventory-${id}`}
              onClick={() => {
                if (location.kind !== "part" || location.id !== id) open({ kind: "part", id }, `inventory-${id}`);
              }}>
              <PartName part={parts[id]} sourceFirst={false} />
            </Button>
          </li>)}</ul>
        </details>)}
      </nav>}
      <div className="stage posthog-stage posthog-part-stage" data-inspector={Boolean(source) || undefined}>
        <header className="posthog-heading">
          <h1 data-posthog-focus={focusTitle} tabIndex={-1}>
            {trace ? diagram?.title ?? "Per-team purge loop" : location.kind === "handoff" ? handoffs[location.from].title :
              location.kind === "part" ? name(location.id) : "Event-property deletion"}
          </h1>
          {location.kind === "part" && !sourceFirst && <code>{parts[location.id].symbol}</code>}
          {location.kind === "overview" && <p>{summary}</p>}
          {enhanced && diagram && codeSymbol && <SourceName symbol={codeSymbol} />}
          {diagram && <p>{diagram.summary}</p>}
        </header>
        {location.kind === "overview" && <section className="posthog-part-map" aria-label="Component overview">
          {postHogPartGroups.map((group, index) => {
            const Icon = groupIcons[group.id];
            return <article key={group.id} className="posthog-part-group">
              <h2><Icon size={18} aria-hidden="true" />{group.title}</h2>
              <ul>{group.parts.map(id => <li key={id}>
                <Button variant="outline" type="button" className="posthog-part-row" data-posthog-focus={`card-${id}`}
                  onClick={() => open({ kind: "part", id }, `card-${id}`)}>
                  <PartName part={parts[id]} sourceFirst={sourceFirst} /><ChevronRight size={16} aria-hidden="true" />
                </Button>
              </li>)}</ul>
              {group.id === "workflow" && <Button variant="ghost" type="button" className="posthog-card-handoff"
                data-posthog-focus="overview-handoff" onClick={() => open({ kind: "handoff", from: "workflow" }, "overview-handoff")}>
                <ArrowRight size={15} aria-hidden="true" />{handoffs.workflow.title}
              </Button>}
              {index < postHogPartGroups.length - 1 && <ArrowRight size={18} aria-hidden="true" className="posthog-map-arrow" />}
            </article>;
          })}
        </section>}
        {location.kind === "part" && <section className="posthog-part-detail" aria-label="Component behavior">
          <div className="posthog-part-description">
            <h2>What it does</h2>
            <p>{parts[location.id].detail}</p>
            <Button variant="outline" type="button" data-posthog-focus="part-source"
              onClick={() => inspect(parts[location.id], "part-source")}>Inspect source</Button>
          </div>
          {outgoing && <div className="posthog-part-description">
            <h2>Outgoing handoff</h2>
            <Button variant="outline" type="button" className="posthog-part-row" data-posthog-focus="outgoing-handoff"
              onClick={() => open({ kind: "handoff", from: outgoing }, "outgoing-handoff")}>
              <span className="posthog-part-name"><strong>{name(postHogHandoffTargets[outgoing])}</strong><small>{handoffs[outgoing].title}</small></span>
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>}
          {partFlow &&
            <Button type="button" data-posthog-focus="open-flow"
              onClick={() => open({ kind: "flow", trace: partFlow }, "open-flow")}>
              Open control flow <ArrowRight size={16} aria-hidden="true" />
            </Button>}
        </section>}
        {location.kind === "handoff" && <section className="posthog-part-detail" aria-label="Component handoff">
          <div className="posthog-part-description">
            <div className="posthog-handoff-route">
              <span>{name(location.from)}</span><ArrowRight size={16} aria-hidden="true" />
              <span>{name(postHogHandoffTargets[location.from])}</span>
            </div>
            <p>{handoffs[location.from].detail}</p>
            <div className="posthog-handoff-actions">
              <Button variant="outline" type="button" data-posthog-focus="handoff-source"
                onClick={() => inspect(handoffs[location.from], "handoff-source")}>Inspect source</Button>
              <Button type="button" data-posthog-focus="handoff-receiver"
                onClick={() => open({ kind: "part", id: postHogHandoffTargets[location.from] }, "handoff-receiver")}>
                Open receiving component <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>}
        {trace && diagram && <AlgorithmGraph key={`${trace}-${side}`} diagram={diagram} selected={source?.flowStep}
          onSelect={state => inspect(state, `flow-${state.id}`, state.id)} />}
        {trace && !diagram && <section className="posthog-part-detail" aria-label="Flow availability">
          <div className="posthog-part-description"><p>This wrapper was added by PR #115657. Before the merge, cleanup ran through the team-record deletion activity.</p></div>
        </section>}
        {source && <Inspector title={source.explanation.title} onDismiss={closeSource} titleRef={element => {
          if (element) element.dataset.posthogFocus = "source-title";
        }} leading={<span className="inspector-category">Pinned source</span>}>
          <div className="detail-section"><p>{source.explanation.detail}</p></div>
          {drill && <div className="detail-section posthog-source-drill">
            <Button type="button" data-posthog-focus="flow-drill" onClick={() => open({ kind: "flow", trace: drill }, "flow-drill", source.flowStep)}>
              {drill === "teams" ? "Open per-team loop" : drill === "purge" && side === "after" ? "Open batch loop" : "Open called routine"}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </div>}
          <EvidenceDisclosure key={`${side}-${source.explanation.title}`} revision={postHogMerge.commits[side]}
            evidence={{ kind: "available", excerpts: source.explanation.sources, expanded: true }} />
        </Inspector>}
      </div>
    </div>
  </main>;
}
