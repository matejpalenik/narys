import { useId } from "react";
import { ArrowRight, Braces, ChevronDown, ExternalLink } from "lucide-react";
import { ArchitectureNodeFace, type NodePresentation } from "./ArchitectureNodeFace";
import { ChangeMark, ConfidenceMark } from "./architecture-visuals";
import { Button } from "./components/ui/button";
import type { RevisionSide } from "./RevisionSwitch";
import type {
  ChangePresentation, Claim, ContextAction, DeploymentEvidence, ObservationPresentation, RecordedIntent, ReferenceLink,
} from "./presentation";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../../../../apps/narys/src/ui/primitives/collapsible";
import { EvidenceDisclosure, EvidenceStatus } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";
export { EvidencePanel as Inspector } from "../../../../../apps/narys/src/feature/architecture/ui/evidence-panel";

type ActionHandler = (action: Exclude<ContextAction, { kind: "unavailable" }>) => void;

function Reference({ link }: { link: ReferenceLink }) {
  return <a className="inspector-reference" href={link.href} target="_blank" rel="noreferrer">
    {link.label}<ExternalLink size={13} aria-hidden="true" />
  </a>;
}

function Claims({ values, revision }: { values?: readonly Claim[]; revision: string }) {
  if (!values?.length) return null;
  return <div className="claim-list">
    {values.map(value => <div key={value.text}>
      <EvidenceStatus kind={value.kind}>{value.kind === "divergence" ? "Possible divergence" : value.kind === "supported" ? "Supported by source" : "Unconfirmed"}</EvidenceStatus>
      {value.kind === "divergence" && <><p><strong>{value.attribution}</strong></p><p>{value.reported}</p></>}
      <p>{value.text}</p>
      {value.kind === "divergence" && <EvidenceDisclosure evidence={value.evidence} revision={revision} />}
    </div>)}
  </div>;
}

export function ContextActions({ actions, onAction }: { actions?: readonly ContextAction[]; onAction: ActionHandler }) {
  const id = useId();
  if (!actions?.length) return null;
  return <div className="inspector-actions" role="group" aria-label="Related observations">
    {actions.map(action => {
      const note = action.kind === "unavailable" ? action.reason : action.kind === "inspect" ? action.uncertainty : undefined;
      const description = `${id}-${action.id}`;
      return <div key={action.id}>
        <Button variant="outline" size="sm" type="button" data-inspector-action={action.id} aria-describedby={note ? description : undefined}
          disabled={action.kind === "unavailable"} onClick={() => { if (action.kind !== "unavailable") onAction(action); }}>
          {action.label}<ArrowRight size={14} aria-hidden="true" />
        </Button>
        {note && <p id={description}>{note}</p>}
      </div>;
    })}
  </div>;
}

export function ChangeDetails({ value, side, revision, intent, deployment, onAction }: {
  value: ChangePresentation;
  side: RevisionSide;
  revision: string;
  intent: RecordedIntent;
  deployment: DeploymentEvidence;
  onAction: ActionHandler;
}) {
  return <>
    <section className="detail-section">
      <h3>{value.responsibility?.title ?? "What changed"}</h3>
      {value.responsibility && <dl className="responsibility-transfer">
        <div data-current={side === "before"}><dt>Before</dt><dd>{value.responsibility.before}</dd></div>
        <div data-current={side === "after"}><dt>After</dt><dd>{value.responsibility.after}</dd></div>
      </dl>}
      <p>{value.summary}</p>
      <Claims values={value.claims} revision={revision} />
      <ContextActions actions={value.related} onAction={onAction} />
      {value.references?.map(link => <Reference key={link.href} link={link} />)}
    </section>
    <section className="detail-section">
      <h3>{intent.kind === "documented" && intent.href ? "Documented intent" : "Why"}</h3>
      {intent.kind === "missing" ? <p>Missing rationale</p>
        : intent.href ? <><p>{intent.text}</p><Reference link={{ href: intent.href, label: intent.reference }} /></>
        : <Collapsible className="rationale-disclosure">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="source-reference h-auto whitespace-normal rounded-none p-0" type="button">
              <Braces size={14} aria-hidden="true" />{intent.reference}<ChevronDown size={14} aria-hidden="true" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent><p><strong>Documented intent</strong> · {intent.text}</p></CollapsibleContent>
        </Collapsible>}
      {intent.kind === "documented" && intent.outcome && <p><strong>{intent.outcome.label}</strong> · {intent.outcome.text}</p>}
    </section>
    <EvidenceDisclosure evidence={value.evidence} revision={revision} />
    <section className="detail-section deployment">
      <h3>Deployment</h3>
      {deployment.kind === "confirmed" ? <EvidenceStatus kind="supported">{`Confirmed in ${deployment.environment} at ${deployment.revision}`}</EvidenceStatus>
        : <EvidenceStatus kind="unconfirmed">Deployment unconfirmed</EvidenceStatus>}
    </section>
  </>;
}

export function ObservationDetails({ observation, revision, node, relationship, onAction }: {
  observation: ObservationPresentation;
  revision: string;
  node?: NodePresentation;
  relationship?: { source: string; target: string };
  onAction: ActionHandler;
}) {
  return <section className="detail-section map-detail">
    {relationship && <p className="relationship-title">{relationship.source} <ArrowRight size={14} aria-hidden="true" /> {relationship.target}</p>}
    {node ? <div className="architecture-inspection"><ArchitectureNodeFace variant="detailed" node={{ ...node, responsibility: observation.description }}
      status={observation.confidence} change={observation.change} /></div> : <>
      <p>{observation.description}</p>
      {(observation.confidence || observation.change) && <div className="observation-marks">
        {observation.confidence && <ConfidenceMark confidence={observation.confidence} />}
        {observation.change && <ChangeMark change={observation.change} />}
      </div>}
    </>}
    {observation.note && <p className="scope-inspector-note">{observation.note}</p>}
    <p className="observation-revision">Revision <code>{revision}</code></p>
    <Claims values={observation.claims} revision={revision} />
    <EvidenceDisclosure key={revision} evidence={observation.evidence} revision={revision} />
    <ContextActions actions={observation.related} onAction={onAction} />
  </section>;
}
