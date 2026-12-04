import { useId, useRef, useState } from "react";
import { ChevronDown, Map, TriangleAlert } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../../../apps/narys/src/ui/primitives/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../../../../apps/narys/src/ui/primitives/collapsible";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import "./first-map-coverage.css";

export function FirstMapCoverage({ revision, unavailable = false }: { readonly revision: string; readonly unavailable?: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const shortRevision = revision.slice(0, 7);

  return <Collapsible className="first-map-coverage" open={open} onOpenChange={setOpen} onKeyDown={event => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }}>
    <span role="status" className="sr-only">
      {unavailable ? `Map unavailable at ${shortRevision}. Files are available.` : `Map available with partial coverage at ${shortRevision}.`}
    </span>
    <CollapsibleTrigger asChild>
      <Button ref={trigger} type="button" variant="outline" size="sm">
        <TriangleAlert aria-hidden="true" data-icon="inline-start" />
        {unavailable ? "View failure details" : "Partial coverage"}
        <ChevronDown aria-hidden="true" data-icon="inline-end" />
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent className="first-map-coverage-panel">
      <Card className="first-map-card" role="region" aria-labelledby={heading}>
        <CardHeader>
          <CardTitle><h2 id={heading}>{unavailable ? "Analysis details" : "Coverage details"}</h2></CardTitle>
          <CardDescription>Revision <code title={revision}>{shortRevision}</code></CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="first-map-scope-list">
            {unavailable && <div>
              <dt>Web app</dt>
              <dd><Badge variant="outline">No findings verified</Badge><p>The evidence did not establish the proposed components or relationships.</p></dd>
            </div>}
            <div>
              <dt>Analysis worker</dt>
              <dd><Badge variant="outline">Failed</Badge><p>Semantic extraction timed out. An automatic retry is pending.</p></dd>
            </div>
            <div>
              <dt>Playwright shell helper</dt>
              <dd><Badge variant="outline">Unsupported language</Badge><p>Shell scripts are outside semantic coverage. The helper is available in Files.</p></dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </CollapsibleContent>
  </Collapsible>;
}

export function FirstMapUnavailable({ revision }: { readonly revision: string }) {
  return <section className="first-map-empty" aria-labelledby="first-map-unavailable-title">
    <Card className="first-map-card">
      <CardHeader>
        <Map className="first-map-empty-icon" size={19} aria-hidden="true" />
        <CardTitle><h1 id="first-map-unavailable-title">Architecture map unavailable</h1></CardTitle>
        <CardDescription>No architecture findings were verified at <code>{revision.slice(0, 7)}</code>.</CardDescription>
      </CardHeader>
      <CardContent><p>Use <strong>Files</strong> in the Code map to browse the repository at this revision.</p></CardContent>
    </Card>
  </section>;
}
