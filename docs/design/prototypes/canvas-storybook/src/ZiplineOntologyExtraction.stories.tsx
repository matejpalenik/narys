import { useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { extraction, projectLoginExtraction, type ExtractionMode } from "./zipline-login-extraction-canvas";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import "./zipline-workflow-relationships.css";
import "./ontology-guided-extraction.css";
import "./zipline-ontology-extraction.css";

const options = {
  complete: "Full evidence",
  tableGap: "Withhold schema",
  implementationGap: "Withhold implementation",
} satisfies Record<ExtractionMode, string>;
const summary = "Trace password sign-in from its mounted route to the session write and the declared database table.";

function ZiplineOntologyExtraction() {
  const [mode, setMode] = useState<ExtractionMode>("complete");
  const [auditOpen, setAuditOpen] = useState(false);
  const canvas = useMemo(() => projectLoginExtraction(mode), [mode]);
  const { route, claim, implementation, gap } = extraction.scenarios[mode];
  const compactResult = claim ? { id: claim.id, action: claim.action, writtenTarget: claim.written, resolvedTable: claim.target } : null;

  return <section className="zipline-extraction" aria-label="Zipline extraction experiment">
    <header className="narys zipline-extraction-bar" data-direction="light" data-look="carbon" data-schematic>
      <div className="zipline-extraction-controls">
        <div role="group" aria-label="Source available to the extractor" className="ontology-rule-picker">
          {(Object.keys(options) as ExtractionMode[]).map((value) => <Button key={value} type="button" size="sm" variant="outline"
            aria-pressed={mode === value} onClick={() => setMode(value)}>{options[value]}</Button>)}
        </div>
        <Badge variant="outline" role="status">{gap ?? "Declared table resolved"}</Badge>
      </div>
      <Button type="button" size="sm" variant="ghost" aria-expanded={auditOpen} aria-controls="zipline-extraction-facts"
        onClick={() => setAuditOpen((open) => !open)}>Extraction details</Button>
      {auditOpen && <div className="zipline-extraction-facts ontology-details" id="zipline-extraction-facts">
          <div>
            <h2>Evidence at this revision</h2>
            <dl>
              <dt>HTTP operation</dt><dd><code>{route.method} {route.path}</code></dd>
              <dt>Callable binding</dt><dd>{implementation ? implementation.name : "Written call only"}</dd>
              <dt>SQL write</dt><dd>{claim ? <code>{claim.action}({claim.written})</code> : "No SQL effect established"}</dd>
              <dt>Table binding</dt><dd>{claim?.target ? <code>{claim.target}</code> : gap}</dd>
            </dl>
          </div>
          <div>
            <h2>{claim ? "Write claim" : "Evidence gap"}</h2>
            {compactResult ? <pre>{JSON.stringify(compactResult, null, 2)}</pre> : <p>The route and written call are available. The selected SQL effect requires the session implementation.</p>}
            {implementation && <p>The selected call rules out the overwrite transaction and the OAuth update. The database deployment and schema search path remain unknown.</p>}
            <details className="ontology-details">
              <summary>Approved ontology terms</summary>
              <pre>{JSON.stringify({
                "HTTP operation": extraction.vocabulary.backend.terms["HTTP operation"],
                "Statement effect": extraction.vocabulary.sql_database.terms["Statement effect"],
                "Write claim": extraction.vocabulary.backend_sql_bridge.terms["Write claim"],
                "resolves to": extraction.vocabulary.sql_database.terms["resolves to"],
              }, null, 2)}</pre>
            </details>
          </div>
      </div>}
    </header>
    <ExpandableWorkflowCanvas {...canvas} title="Zipline sign-in writes" section="Ontology-guided extraction"
      summary={{ before: summary, after: summary }} snapshot={ziplineSnapshot} codeMap fitOverview preserveViewportOnToggle movableNodes />
  </section>;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Ontology-guided extraction/Zipline",
  id: "narys-architecture-canvas-ontology-guided-extraction-zipline",
  component: ZiplineOntologyExtraction,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof ZiplineOntologyExtraction>;

export default meta;
export const SignInToSql: StoryObj<typeof meta> = { name: "Sign-in to SQL" };
