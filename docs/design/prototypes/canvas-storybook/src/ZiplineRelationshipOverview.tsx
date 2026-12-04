import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Button } from "./components/ui/button";
import { ExpandableCodeMap } from "./narys-repository/Components/ExpandableCodeMap";
import { layoutExpandableFlow, type ExpandableState } from "./expandable-flow";
import { Inspector } from "./Inspector";
import { AlgorithmGraph } from "./narys-repository/Components/AlgorithmGraph";
import type { FlowChildPreview, FlowViewportTarget } from "./narys-repository/Components/flow-types";
import type { FlowState, PostHogFlowDiagram } from "./posthog-purge-review";
import { ziplineSemanticBoard } from "./zipline-semantic-map";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import { relationshipWorkflow, ziplineOverviewTransitions, ziplineRelationshipPositions, ziplineWorkflowRelationships } from "./zipline-workflow-relationships";
import "./expandable-workflow.css";
import "./zipline-workflow-relationships.css";

const states = ziplineRelationshipPositions.map(position => ({ ...ziplineSemanticBoard.navigation.pathTo(position.id).at(-1)!, ...position, body: undefined }));
const diagram: PostHogFlowDiagram = {
  states, transitions: ziplineOverviewTransitions, title: "Zipline workflow relationship graph", summary: "",
  bounds: { x: 0, y: 40, width: 1130, height: 445 },
};

export function ZiplineRelationshipOverview() {
  const [panel, setPanel] = useState<ExpandableState>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [evidence, setEvidence] = useState<FlowState | ExpandableState>();
  const [located, setLocated] = useState<string>();
  const [target, setTarget] = useState<FlowViewportTarget>();
  const workspace = useRef<HTMLElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const panelTitle = useRef<HTMLHeadingElement | null>(null);
  const sourceTitle = useRef<HTMLHeadingElement | null>(null);
  const focusOnClose = useRef(false);

  const layout = useMemo(() => panel?.body
    ? layoutExpandableFlow(panel.body, expanded, panel.title, 42) : undefined, [panel, expanded]);

  useLayoutEffect(() => {
    if (panel) panelTitle.current?.focus({ preventScroll: true });
    else if (focusOnClose.current) {
      const control = returnFocus.current?.isConnected ? returnFocus.current
        : workspace.current?.querySelector<HTMLElement>(".code-map-heading");
      control?.focus({ preventScroll: true });
      focusOnClose.current = false;
    }
  }, [panel]);

  useLayoutEffect(() => {
    if (evidence) sourceTitle.current?.focus({ preventScroll: true });
  }, [evidence]);

  function openPanel(id: string, inspect = false) {
    const path = ziplineSemanticBoard.navigation.pathTo(id);
    const detail = path.filter(state => state.body).at(-1);
    if (!detail) return;
    if (!panel) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPanel(relationshipWorkflow(detail));
    setExpanded(new Set());
    setEvidence(inspect || detail.id !== id ? path.at(-1) : undefined);
  }

  function closePanel() {
    focusOnClose.current = true;
    setPanel(undefined);
    setEvidence(undefined);
  }

  const openControls = new Map<string, FlowChildPreview>(states.map(state => [state.id, {
    id: state.id, label: state.title, action: `Open details for ${state.title}`, onOpen: () => openPanel(state.id),
  }]));
  const panelControls = new Map<string, FlowChildPreview>(layout?.controls.map(state => [state.id, {
    id: state.id, label: state.title, expanded: expanded.has(state.id),
    onOpen: () => setExpanded(current => {
      const next = new Set(current);
      if (next.has(state.id)) next.delete(state.id);
      else next.add(state.id);
      return next;
    }),
  }]) ?? []);
  const related = evidence ? ziplineWorkflowRelationships.filter(item => item.from === evidence.id) : [];

  return <main ref={workspace} className="narys posthog-review zipline-relationship-overview" data-direction="light" data-look="carbon" data-schematic
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      if (evidence) setEvidence(undefined);
      else if (panel) closePanel();
    }}>
    <WorkspaceProjectBar repository={ziplineSnapshot.repository} actions={<Button asChild variant="outline" size="sm">
      <a href={ziplineSnapshot.url} target="_blank" rel="noreferrer">Source at {ziplineSnapshot.revision.slice(0, 7)}</a>
    </Button>} />
    <div className="expandable-with-code-map">
      <ExpandableCodeMap states={states} expanded={expanded} active={located} onToggle={() => {}}
        repository={ziplineSemanticBoard.repositoryIndex} sourceNavigation={ziplineSemanticBoard.navigation}
        onOpenSource={id => openPanel(id)}
        onLocate={id => { setLocated(id); setTarget({ id, keepZoom: true }); }} />
      <div className="stage posthog-stage expandable-workflow-stage relationship-overview-stage">
        <header className="posthog-heading">
          <h1>Workflow relationships</h1>
          <p>Follow how startup and sign-in use the same database. Open a workflow to inspect its steps.</p>
        </header>
        <AlgorithmGraph diagram={diagram} drilldowns={openControls} onSelect={state => openPanel(state.id, true)}
          preserveViewport readableOverview located={located} viewportTarget={target} />
        {panel && layout && <section className="floating-workflow" role="dialog" aria-modal="false" aria-labelledby="zipline-workflow-panel-title">
          <header>
            <div>
              <h2 ref={panelTitle} tabIndex={-1} id="zipline-workflow-panel-title">{panel.title}</h2>
              <p>{panel.detail}</p>
            </div>
            <Button type="button" size="icon-sm" variant="outline" aria-label="Close workflow details" onClick={closePanel}>
              <X size={16} aria-hidden="true" />
            </Button>
          </header>
          <div className="floating-workflow-body" data-inspector={Boolean(evidence) || undefined}>
            <AlgorithmGraph key={panel.id} diagram={layout.diagram} regions={layout.regions} drilldowns={panelControls}
              selected={evidence?.id} preserveViewport onSelect={setEvidence} />
            {evidence && <Inspector title={evidence.title} onDismiss={() => setEvidence(undefined)}
              titleRef={element => { sourceTitle.current = element; }} leading={<span className="inspector-category">Pinned source</span>}>
              <div className="detail-section"><p>{evidence.detail}</p></div>
              {related.length > 0 && <section className="detail-section source-navigation-links">
                <h3>Related workflow or component</h3>
                {related.map(relation => <Button variant="outline" size="sm" key={relation.id} type="button"
                  onClick={() => openPanel(relation.open)}>{relation.destination}</Button>)}
              </section>}
              <EvidenceDisclosure key={evidence.id} revision={ziplineSnapshot.revision}
                evidence={{ kind: "available", excerpts: evidence.sources, expanded: true }} />
            </Inspector>}
          </div>
        </section>}
      </div>
    </div>
  </main>;
}
