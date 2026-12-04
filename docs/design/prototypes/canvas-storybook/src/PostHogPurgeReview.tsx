import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Database, SquareCode, Workflow } from "lucide-react";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { EvidenceDisclosure, EvidenceStatus } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { Button } from "./components/ui/button";
import { Inspector } from "./Inspector";
import { AlgorithmGraph } from "./narys-repository/Components/AlgorithmGraph";
import { componentSteps, flowComparison, postHogMerge, purgeComponents, type Explanation, type PurgeComponentId } from "./posthog-purge-review";
import type { RevisionSide } from "./RevisionSwitch";
import { WalkthroughNavigation } from "./WalkthroughNavigation";
import type { WorkspaceScope } from "./workspace-model";

type View = "overview" | PurgeComponentId | "algorithm";
const overview: WorkspaceScope = { id: "overview", label: "System overview", title: "System overview", kind: "overview" };
const algorithm: WorkspaceScope = { id: "algorithm", label: "Control flow", title: "Control flow", kind: "implementation" };
const components: Record<PurgeComponentId, WorkspaceScope> = {
  workflow: { id: "workflow", label: "Team deletion workflow", title: "Team deletion workflow", kind: "components" },
  purge: { id: "purge", label: "Event-property cleanup", title: "Event-property cleanup", kind: "components" },
  database: { id: "database", label: "Django database layer", title: "Django database layer", kind: "components" },
};
const symbols = { workflow: Workflow, purge: SquareCode, database: Database } as const;

/** Explores components and the pinned control flow for one real PostHog merge. */
export function PostHogPurgeReview() {
  const [side, setSide] = useState<RevisionSide>("after");
  const [view, setView] = useState<View>("overview");
  const [selected, setSelected] = useState<(Explanation & { readonly id?: string }) | null>(null);
  const workspace = useRef<HTMLElement>(null);
  const restoreFocus = useRef<string | null>(null);
  const component = view === "overview" || view === "algorithm" ? null : purgeComponents.find(item => item.id === view);
  const comparison = flowComparison[side];
  const levels = component ? [overview, components[component.id]] : view === "algorithm" ? [overview, components.purge, algorithm] : [overview];

  useLayoutEffect(() => {
    const target = restoreFocus.current && workspace.current?.querySelector<HTMLElement>(restoreFocus.current);
    if (target) target.focus({ preventScroll: true });
    restoreFocus.current = null;
  }, [view, selected]);

  function go(next: View, focus = "[data-review-title]") {
    if (next === view) return;
    restoreFocus.current = focus;
    setSelected(null);
    setView(next);
  }

  function back() {
    if (view === "algorithm") go("purge", "[data-open-algorithm]");
    else if (component) go("overview", `[data-open-component="${component.id}"]`);
  }

  function closeSource() {
    restoreFocus.current = selected?.id ? `[data-flow-step="${selected.id}"]` : "[data-review-title]";
    setSelected(null);
  }

  function selectRevision(next: RevisionSide) {
    setSide(next);
    setSelected(next !== side && selected?.id
      ? flowComparison[next].states.find(state => state.id === selected.id) ?? null : next === side ? selected : null);
  }

  const relatedComponent: PurgeComponentId = component?.id === "purge" ? "database" : "purge";

  return <main className="narys posthog-review" data-direction="light" data-look="carbon" data-schematic
    ref={workspace} aria-label="PostHog merge walkthrough" onKeyDown={event => {
      if (event.key === "Escape") { if (selected) closeSource(); else back(); }
    }}>
    <WorkspaceProjectBar repository={postHogMerge.repository} branch={postHogMerge.branch}
      actions={<Button asChild variant="outline" size="sm"><a href={postHogMerge.url} target="_blank" rel="noreferrer">Open PR on GitHub</a></Button>} />
    <WalkthroughNavigation levels={levels} mergeId={postHogMerge.id} revisions={postHogMerge.commits} side={side}
      backLabel={view === "algorithm" ? "Back to Event-property cleanup" : component ? "Back to System overview" : undefined}
      onBack={back} onLevel={id => id === "purge" ? go("purge", "[data-open-algorithm]") : go("overview")}
      onSide={selectRevision} />
    <div className="stage posthog-stage" data-inspector={Boolean(selected) || undefined}>
      <header className="posthog-heading">
        <h1 data-review-title tabIndex={-1}>{view === "algorithm" ? comparison.title : component?.label ?? "Event-property deletion"}</h1>
        <p>{view === "algorithm" ? comparison.summary : component?.role
          ?? (side === "after" ? "A dedicated step removes event properties in batches before deleting Team rows."
            : "The Team row cascade handles event-property cleanup.")}</p>
      </header>
      {view === "overview" && <section className="posthog-architecture" aria-label="Component overview">
        {purgeComponents.map(({ id, label, role }, index) => {
          const Symbol = symbols[id];
          return <article className="posthog-component-card" key={id}>
            <Button variant="ghost" type="button" aria-label={`Open ${label}`} data-open-component={id} onClick={() => go(id)}>
              <Symbol size={20} aria-hidden="true" /><span><strong>{label}</strong><small>{role}</small></span>
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
            <ul>{componentSteps[side][id].map(step => <li key={step.title}>{step.title}</li>)}</ul>
            {index < purgeComponents.length - 1 && <ArrowRight aria-hidden="true" size={21} className="posthog-component-link" />}
          </article>;
        })}
      </section>}
      {component && <section className="posthog-component-focus" aria-label={component.label}>
        {componentSteps[side][component.id].map(step => <Button key={step.title} variant="outline" type="button"
          aria-pressed={selected?.title === step.title} onClick={() => { restoreFocus.current = "[data-source-title]"; setSelected(step); }}>
          <span><strong>{step.title}</strong><small>{step.detail}</small></span><ArrowRight size={16} aria-hidden="true" />
        </Button>)}
        <div className="posthog-component-actions">
          {component.id === "purge" && <Button variant="default" data-open-algorithm type="button" onClick={() => go("algorithm")}>
            Open control flow <ArrowRight size={16} aria-hidden="true" />
          </Button>}
          <Button variant="outline" type="button" onClick={() => go(relatedComponent)}>Open {components[relatedComponent].label}</Button>
        </div>
      </section>}
      {view === "algorithm" && <AlgorithmGraph key={side} diagram={comparison} selected={selected?.id}
        onSelect={state => { restoreFocus.current = "[data-source-title]"; setSelected(state); }} />}
      {selected && <Inspector title={selected.title} onDismiss={closeSource} titleRef={element => {
        if (element) element.dataset.sourceTitle = "";
      }} leading={<span className="inspector-category">Pinned source</span>}>
        <div className="detail-section"><p>{selected.detail}</p><EvidenceStatus kind="supported">Supported by source</EvidenceStatus></div>
        <EvidenceDisclosure key={`${side}-${selected.title}`} revision={postHogMerge.commits[side]}
          evidence={{ kind: "available", excerpts: selected.sources, expanded: true }} />
      </Inspector>}
    </div>
  </main>;
}
