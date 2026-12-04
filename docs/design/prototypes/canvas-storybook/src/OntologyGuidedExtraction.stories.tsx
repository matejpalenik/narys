import { useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Check, CircleHelp } from "lucide-react";
import { EvidenceDisclosure } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { patternCanvas } from "./pattern-graph";
import { sessionExtractionGraph, sessionOntology, type SessionPredicate } from "./zipline-ontology";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import "./zipline-workflow-relationships.css";
import "./ontology-guided-extraction.css";

const predicates = ["createsTable", "writesRows"] as const;
const summary = "Follow how a migration and a guarded session write resolve to the same table.";

function OntologyGuidedExtraction() {
  const [predicate, setPredicate] = useState<SessionPredicate>("writesRows");
  const [includeSchema, setIncludeSchema] = useState(true);
  const { claims, canvas } = useMemo(() => {
    const extraction = sessionExtractionGraph(includeSchema);
    return { claims: extraction.claims, canvas: patternCanvas(extraction.graph, ziplineSnapshot.repository, ziplineSnapshot.revision) };
  }, [includeSchema]);
  const { rule, checks, relationship, guard } = claims[predicate];
  const [firstSource, ...otherSources] = checks.filter(check => check.available).map(check => ({
    ...check.source, label: check.label,
  }));
  const graphRecord = relationship && {
    subject: relationship.from,
    predicate: rule.predicate,
    object: relationship.to,
    ...(guard && { guard }),
    revision: ziplineSnapshot.revision,
    evidence: relationship.sources.map(source => `${source.path}#${source.range}`),
  };

  return <div className="ontology-workbench">
    <ExpandableWorkflowCanvas {...canvas} title="Zipline · Session lifecycle" section="Design patterns"
      summary={{ before: summary, after: summary }} snapshot={ziplineSnapshot} fitOverview preserveViewportOnToggle movableNodes />
    <aside className="narys ontology-inspector" data-direction="light" data-look="carbon" data-schematic
      aria-labelledby="ontology-heading">
      <header>
        <h2 id="ontology-heading">Ontology-guided extraction</h2>
        <p>Pinned fixture replay at <code>{ziplineSnapshot.revision.slice(0, 7)}</code></p>
      </header>
      <section aria-label="Relationships">
        <div className="ontology-rule-picker" role="group" aria-label="Inspect a relationship">
          {predicates.map(key => <Button key={key} type="button" variant="outline" size="sm"
            aria-pressed={key === predicate} onClick={() => setPredicate(key)}>
            {sessionOntology[key].label}
          </Button>)}
        </div>
        <h3>Ontology rule</h3>
        <div className="ontology-signature">
          <span>{rule.from}</span><ArrowRight size={13} aria-hidden="true" />
          <code>{rule.predicate}</code><ArrowRight size={13} aria-hidden="true" /><span>{rule.to}</span>
        </div>
        <p>{rule.condition === "none" ? "Keep the DDL instruction and its pinned source range." : "Keep the condition when the write is guarded."}</p>
        <details className="ontology-details">
          <summary>View ontology definitions</summary>
          <pre>{JSON.stringify(sessionOntology, null, 2)}</pre>
        </details>
      </section>
      <section aria-labelledby="ontology-evidence-heading">
        <div className="ontology-section-heading">
          <h3 id="ontology-evidence-heading">Required evidence</h3>
          <Button type="button" variant="outline" size="sm" onClick={() => setIncludeSchema(current => !current)}>
            {includeSchema ? "Hide schema binding" : "Restore schema binding"}
          </Button>
        </div>
        <ul className="ontology-checks">
          {checks.map(check => <li key={check.label}>
            {check.matched ? <Check size={16} aria-hidden="true" /> : <CircleHelp size={16} aria-hidden="true" />}
            <span>{check.label}<small>{check.matched ? "Found" : check.available ? "Unconfirmed" : "Source omitted"}</small></span>
          </li>)}
        </ul>
        {firstSource && <EvidenceDisclosure key={`${predicate}-${includeSchema}`} revision={ziplineSnapshot.revision}
          evidence={{ kind: "available", excerpts: [firstSource, ...otherSources] }} />}
      </section>
      <section aria-labelledby="ontology-result-heading">
        <div className="ontology-section-heading">
          <h3 id="ontology-result-heading">Graph result</h3>
          <span role="status"><Badge variant="outline" data-supported={Boolean(relationship)}>
            {relationship ? "Edge emitted" : "Edge withheld"}
          </Badge></span>
        </div>
        <p>{relationship
          ? <>Points to <strong>UserSession</strong> at this revision.</>
          : "The table symbol is unresolved in the supplied evidence, so the write edge is withheld."}</p>
        {guard && <code className="ontology-guard">{guard}</code>}
        {graphRecord && <details className="ontology-details">
          <summary>View emitted claim</summary>
          <pre>{JSON.stringify(graphRecord, null, 2)}</pre>
        </details>}
      </section>
    </aside>
  </div>;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Ontology-guided extraction",
  id: "narys-architecture-canvas-ontology-guided-extraction",
  component: OntologyGuidedExtraction,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof OntologyGuidedExtraction>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ZiplineSessionLifecycle: Story = { name: "Zipline · Session lifecycle" };
