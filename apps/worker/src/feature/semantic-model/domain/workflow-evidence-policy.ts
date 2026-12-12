import type { EvidenceSpan } from '@narys/semantic-model/domain/source-evidence';
import type { SourceLocation } from './source-anchor';

/** Source anchors whose bytes, revision and access are verified before recognition. */
export interface WorkHandoffEvidence {
  readonly write: EvidenceSpan;
  readonly claim: EvidenceSpan;
  readonly dispatch: EvidenceSpan;
  readonly mediator: EvidenceSpan;
  readonly consumer?: EvidenceSpan;
  readonly work?: EvidenceSpan;
}

/** An exact compiler binding for a literal callback supplied at one ingress. */
export interface HandoffCallback {
  readonly invocation: SourceLocation;
  readonly ingress: SourceLocation;
  readonly target: SourceLocation;
}

/** Independently recognized source mechanics for a definition-level handoff. */
export interface WorkHandoffProof {
  readonly resource: string;
  readonly keys: readonly string[];
  readonly discriminator: readonly string[];
  readonly write: SourceLocation;
  readonly claim: SourceLocation;
  readonly dispatch: SourceLocation;
  readonly eligibility: SourceLocation;
  readonly mediatorDeclaration?: SourceLocation;
  readonly admission?: SourceLocation;
  /** Requires each database adapter call to resolve to the checked source implementation. */
  readonly adapterBindings?: readonly {
    readonly invocation: SourceLocation;
    readonly callable: SourceLocation;
  }[];
  readonly admissionDispatch?: {
    readonly invocation: SourceLocation;
    readonly ingress: SourceLocation;
  };
  readonly callbackDispatch?: HandoffCallback & {
    readonly produced: SourceLocation;
    readonly consumed: readonly SourceLocation[];
  };
  readonly scheduledContinuation?: {
    readonly producer: HandoffCallback;
    readonly receiver: HandoffCallback;
    readonly produced: SourceLocation;
    readonly consumed: readonly SourceLocation[];
  };
  readonly claimCondition?: SourceLocation;
  readonly dispatchConditions?: readonly SourceLocation[];
  readonly executionEvidence?: readonly SourceLocation[];
  readonly forwarding?: { readonly invocation: SourceLocation; readonly callable: SourceLocation };
}

/** Recognizes a supported handoff using pinned source, before canonical allocation. */
export interface WorkflowEvidencePolicy {
  handoff(evidence: WorkHandoffEvidence): WorkHandoffProof | undefined;
}
