import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Braces, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Input } from "../../../../../apps/narys/src/ui/primitives/input";
import { Button } from "./components/ui/button";
import { layoutExpandableFlow, type ExpandableState } from "./expandable-flow";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { Inspector } from "./Inspector";
import { AlgorithmGraph } from "./narys-repository/Components/AlgorithmGraph";
import { RepositoryFileIndex } from "./narys-repository/Components/RepositoryFileIndex";
import { layoutSystemMap } from "./runtime-boundary-layout";
import { ziplineAlgorithmIndex, ziplineAlgorithms, ziplineRepositoryWithAlgorithms, type ZiplineAlgorithm } from "./zipline-algorithms";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import "./zipline-algorithm-experiment.css";

const repositorySummary = "Open Receive uploads or Expire files & collect metrics to expand the algorithm in place.";

export function ZiplineAlgorithmExperiment({ approach }: { readonly approach: "catalog" | "inline" | "outcomes" }) {
  if (approach === "inline") {
    return <ExpandableWorkflowCanvas snapshot={ziplineSnapshot} title="Zipline architecture" section="Repository overview"
      summary={{ before: repositorySummary, after: repositorySummary }} workflow={ziplineRepositoryWithAlgorithms}
      canvasLayout={layoutSystemMap} repositoryIndex={ziplineAlgorithmIndex} codeMap keepOverviewOnComponentToggle />;
  }
  return <BehaviorWorkspace approach={approach} />;
}

function WorkflowCatalog({ query, onFilter, onOpen }: {
  readonly query: string;
  readonly onFilter: (query: string) => void;
  readonly onOpen: (algorithm: ZiplineAlgorithm) => void;
}) {
  const search = query.trim().toLowerCase();
  const results = ziplineAlgorithms.filter(algorithm => {
    const owner = ziplineAlgorithmIndex.areas[algorithm.owner].title;
    return [algorithm.title, owner, algorithm.entrypoint].some(label => label.toLowerCase().includes(search));
  });

  return <section className="zipline-workflow-catalog" aria-label="Workflows">
    <Input type="search" aria-label="Filter workflows" placeholder="Find a workflow, component, or entry point"
      value={query} onChange={event => onFilter(event.target.value)} />
    {results.length ? <ul>{results.map(algorithm => <li key={algorithm.id}>
      <Button type="button" variant="outline" className="zipline-workflow-card"
        aria-label={`Open ${algorithm.title}`} data-workflow-choice={algorithm.id} onClick={() => onOpen(algorithm)}>
        <span className="zipline-workflow-text">
          <code>{algorithm.entrypoint}</code>
          <strong>{algorithm.title}</strong>
          <span>{ziplineAlgorithmIndex.areas[algorithm.owner].title}</span>
        </span>
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </li>)}</ul> : <p role="status">No workflows match your search.</p>}
  </section>;
}

const closed = new Set<string>();

function BehaviorWorkspace({ approach }: { readonly approach: "catalog" | "outcomes" }) {
  const [algorithm, setAlgorithm] = useState<ZiplineAlgorithm | undefined>(approach === "outcomes" ? ziplineAlgorithms[0] : undefined);
  const [outcomeId, setOutcomeId] = useState<string>();
  const [selected, setSelected] = useState<ExpandableState>();
  const [activeFileScope, setActiveFileScope] = useState<string>();
  const [query, setQuery] = useState("");
  const [filesOpen, setFilesOpen] = useState(true);
  const filesId = useId();
  const workspace = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const evidenceHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterNavigation = useRef<string | undefined>(undefined);
  const sourceControl = useRef<HTMLElement | null>(null);
  const outcome = algorithm?.outcomes.find(item => item.id === outcomeId) ?? algorithm?.outcomes[0];
  const scope = activeFileScope ?? algorithm?.id;
  const title = approach === "outcomes" ? "Explain an outcome" : algorithm?.title ?? "Zipline workflows";
  const graph = useMemo(() => algorithm && approach === "catalog"
    ? layoutExpandableFlow(algorithm.flow, closed, algorithm.title, 36) : undefined, [algorithm, approach]);
  const viewportTarget = useMemo(() => selected ? { id: selected.id } : undefined, [selected]);

  useLayoutEffect(() => {
    if (selected) evidenceHeading.current?.focus({ preventScroll: true });
  }, [selected]);

  useLayoutEffect(() => {
    const focus = focusAfterNavigation.current;
    if (focus === undefined) return;
    const target = workspace.current?.querySelector<HTMLElement>(`[data-workflow-choice="${focus}"]`) ?? heading.current;
    target?.focus({ preventScroll: true });
    focusAfterNavigation.current = undefined;
  }, [algorithm]);

  function openAlgorithm(next: ZiplineAlgorithm) {
    if (approach === "catalog") focusAfterNavigation.current = "";
    setAlgorithm(next);
    setOutcomeId(undefined);
    setSelected(undefined);
    setActiveFileScope(undefined);
  }

  function goToCatalog() {
    focusAfterNavigation.current = algorithm?.id;
    setAlgorithm(undefined);
    setSelected(undefined);
    setActiveFileScope(undefined);
  }

  function inspect(id: string, button?: HTMLElement) {
    const step = algorithm?.flow.states.find(state => state.id === id);
    if (!step) return;
    sourceControl.current = button ?? workspace.current?.querySelector<HTMLElement>(`[data-flow-step="${id}"]`) ?? null;
    setSelected(step);
    setActiveFileScope(id);
  }

  function closeEvidence() {
    if (!selected) return;
    sourceControl.current?.focus({ preventScroll: true });
    sourceControl.current = null;
    setSelected(undefined);
  }

  const FilesIcon = filesOpen ? PanelLeftClose : PanelLeftOpen;

  return <main ref={workspace} className="narys posthog-review zipline-behavior" data-direction="light" data-look="carbon" data-schematic
    aria-label={title} onKeyDown={event => { if (event.key === "Escape") closeEvidence(); }}>
    <WorkspaceProjectBar repository={ziplineSnapshot.repository} actions={<Button asChild variant="outline" size="sm">
      <a href={ziplineSnapshot.url} target="_blank" rel="noreferrer">Source at {ziplineSnapshot.revision.slice(0, 7)}</a>
    </Button>} />
    <div className="expandable-with-code-map">
      <nav className="expandable-code-map" aria-label="Files" data-open={filesOpen || undefined}>
        <Button type="button" variant="ghost" className="code-map-heading" aria-expanded={filesOpen} aria-controls={filesId}
          aria-label={filesOpen ? "Hide files" : "Show files"} onClick={() => setFilesOpen(!filesOpen)}>
          <FilesIcon size={16} aria-hidden="true" /><span>Files</span>
        </Button>
        <div id={filesId} className="code-map-scroll" hidden={!filesOpen}>
          <RepositoryFileIndex index={ziplineAlgorithmIndex} active={scope} />
        </div>
      </nav>
      <div className="stage posthog-stage expandable-workflow-stage" data-inspector={Boolean(selected) || undefined}>
        <header className="posthog-heading">
          {approach === "catalog" && algorithm && <Button type="button" variant="ghost" className="zipline-workflow-back" onClick={goToCatalog}>
            <ArrowLeft size={15} aria-hidden="true" /> All workflows
          </Button>}
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {approach === "catalog" && <p>{algorithm ? <><code>{algorithm.entrypoint}</code> · {algorithm.scope}</>
            : "Find a behavior by entry point, then open its control flow."}</p>}
          {approach === "outcomes" && <p>Choose a case to see the decisions and writes that produce its result.</p>}
        </header>
        {approach === "catalog" && !algorithm && <WorkflowCatalog query={query} onFilter={setQuery} onOpen={openAlgorithm} />}
        {graph && <AlgorithmGraph key={algorithm?.id} diagram={graph.diagram} regions={graph.regions} preserveViewport
          selected={selected?.id} viewportTarget={viewportTarget} onSelect={state => inspect(state.id)} />}
        {approach === "outcomes" && algorithm && outcome && <section className="zipline-outcome-explorer" aria-label="Outcome explorer">
          <div className="zipline-algorithm-choices" role="group" aria-label="Behavior">
            {ziplineAlgorithms.map(item => <Button type="button" variant="outline" size="sm" key={item.id}
              aria-pressed={item.id === algorithm.id} onClick={() => openAlgorithm(item)}>{item.title}</Button>)}
          </div>
          <p className="zipline-outcome-scope"><code>{algorithm.entrypoint}</code> · {algorithm.scope}</p>
          <div className="zipline-outcome-choices" role="group" aria-label="Scenario">
            {algorithm.outcomes.map(item => <Button type="button" variant="outline" key={item.id}
              aria-pressed={item.id === outcome.id} onClick={() => {
                setOutcomeId(item.id);
                setSelected(undefined);
                setActiveFileScope(undefined);
              }}>{item.question}</Button>)}
          </div>
          <div className="zipline-result" aria-live="polite"><h2>Outcome</h2><p>{outcome.result}</p></div>
          <ol className="zipline-outcome-steps" aria-label="Code path">
            {outcome.steps.map((id, index) => {
              const step = algorithm.flow.states.find(state => state.id === id);
              const edge = algorithm.flow.transitions.find(edge => edge.from === outcome.steps[index - 1] && edge.to === id);
              if (!step) return null;
              return <li key={`${id}-${index}`}>
                {edge?.label && <span className="zipline-path-branch">{edge.label}</span>}
                <Button type="button" variant="outline" className="zipline-path-step" data-outcome-step={step.id}
                  data-kind={step.kind} aria-label={`Inspect ${step.title}`} aria-pressed={selected?.id === step.id}
                  onClick={event => inspect(step.id, event.currentTarget)}>
                  <span><strong>{step.title}</strong><small>{step.detail}</small></span>
                  <Braces size={16} aria-hidden="true" />
                </Button>
              </li>;
            })}
          </ol>
        </section>}
        {selected && <Inspector title={selected.title} onDismiss={closeEvidence} titleRef={element => { evidenceHeading.current = element; }}
          leading={<span className="inspector-category">Pinned source</span>}>
          <div className="detail-section"><p>{selected.detail}</p></div>
          <EvidenceDisclosure key={selected.id} revision={ziplineSnapshot.revision}
            evidence={{ kind: "available", excerpts: selected.sources, expanded: true }} />
        </Inspector>}
      </div>
    </div>
  </main>;
}
