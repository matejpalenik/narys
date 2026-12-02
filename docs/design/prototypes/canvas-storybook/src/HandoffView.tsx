import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Box } from "lucide-react";
import { EvidenceDisclosure, EvidenceStatus } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
import { Button } from "./components/ui/button";
import { Inspector } from "./Inspector";
import type { RevisionSide } from "./RevisionSwitch";
import type { ObservationPresentation } from "./presentation";

/** A selectable component or connection with evidence for the displayed revision. */
export interface HandoffStep {
  readonly id: string;
  readonly kind: "component" | "connection" | "outcome";
  readonly label: string;
  readonly detail?: string;
  readonly observation: Pick<ObservationPresentation, "title" | "description" | "confidence" | "evidence">;
}

/** The relevant portion of one merge side, including its initial evidence selection. */
export interface HandoffRevision {
  readonly summary: string;
  readonly selected: string;
  readonly steps: readonly [HandoffStep, ...HandoffStep[]];
}

/** A Storybook handoff attached to one pinned merge comparison. */
export interface HandoffPresentation {
  readonly mergeId: number;
  readonly title: string;
  readonly revisions: Readonly<Record<RevisionSide, HandoffRevision>>;
}

/** Shows the selected side of a handoff and its evidence. */
export function HandoffView({ handoff, commit, side }: {
  readonly handoff: HandoffPresentation;
  readonly commit: string;
  readonly side: RevisionSide;
}) {
  const [selected, setSelected] = useState(handoff.revisions[side].selected);
  const title = useRef<HTMLHeadingElement>(null);
  const revision = handoff.revisions[side];
  const active = revision.steps.find(step => step.id === selected)
    ?? revision.steps.find(step => step.id === revision.selected) ?? revision.steps[0];
  const { confidence, description, evidence } = active.observation;

  useLayoutEffect(() => {
    title.current?.focus();
  }, []);

  return <section className="stage handoff-stage" aria-label="Focused handoff">
    <header className="handoff-heading">
      <h1 ref={title} tabIndex={-1}>{handoff.title}</h1>
    </header>
    <section className="handoff-canvas" aria-label="Handoff path">
      <div className="handoff-content">
        <p className="handoff-summary" role="status">{revision.summary}</p>
        <ol className="handoff-trace" aria-label="Ordered handoff steps">
          {revision.steps.map(step => <li key={step.id} className="handoff-step" data-kind={step.kind}>
            <Button variant="outline" type="button" aria-pressed={step.id === active.id}
              aria-label={`Inspect ${step.label}`} onClick={() => setSelected(step.id)}>
              {step.kind === "component" && <Box size={16} aria-hidden="true" />}
              <span><strong>{step.label}</strong>{step.detail && <small>{step.detail}</small>}</span>
            </Button>
            {step.kind === "connection" && <>
              <ArrowRight className="handoff-arrow-right" size={16} aria-hidden="true" />
              <ArrowDown className="handoff-arrow-down" size={16} aria-hidden="true" />
            </>}
          </li>)}
        </ol>
      </div>
    </section>
    <Inspector id="handoff-inspector" title={active.observation.title}
      leading={<span className="inspector-category">Architecture evidence</span>}>
      <div className="detail-section">
        <p>{description}</p>
        {confidence && <EvidenceStatus kind={confidence}>
          {confidence === "supported" ? "Supported by source" : "Unconfirmed"}
        </EvidenceStatus>}
        <p title={commit}>Revision <code>{commit}</code></p>
      </div>
      <EvidenceDisclosure key={`${side}-${active.id}`} revision={commit}
        evidence={evidence?.kind === "available" ? { ...evidence, expanded: true } : evidence} />
    </Inspector>
  </section>;
}
