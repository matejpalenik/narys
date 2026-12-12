import type {
  SEMANTIC_FINDINGS_VERSION,
  SemanticFindingsIdentity,
} from '../contract/semantic-findings-contract';

/** Source-only inputs whose submission must respect current repository authorization. */
export interface ManagedSemanticInputs {
  readonly identity: SemanticFindingsIdentity;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly authorize: (signal: AbortSignal) => Promise<void>;
  readonly recoverSubmission?: string;
  readonly rememberSubmission?: (fingerprint: string) => void | Promise<void>;
}

/** Durable identity of one investigation and its staging requirement. */
export interface ManagedSemanticReceipt {
  readonly version: typeof SEMANTIC_FINDINGS_VERSION;
  readonly sessionId: string;
  readonly environmentId: string;
  readonly fingerprint: string;
  readonly stageBeforeTurn: boolean;
}

/** A provider diagnostic that can be stored without request or error bodies. */
export interface ManagedSemanticDiagnostic {
  readonly operation:
    | 'archive'
    | 'upload'
    | 'attachment'
    | 'session-creation'
    | 'session-recovery'
    | 'turn-submission'
    | 'execution'
    | 'artifact-retrieval'
    | 'session-cleanup';
  readonly certainty: 'rejected' | 'uncertain';
  readonly code: string;
  readonly status?: number;
  readonly parameter?: string;
  readonly requestId?: string;
  readonly artifactBytes?: number;
}

/** An action was rejected or its acknowledgement remains uncertain. */
export class ManagedSemanticFailure extends Error {
  public constructor(readonly diagnostic: ManagedSemanticDiagnostic) {
    super(`Managed semantic ${diagnostic.operation} failed (${diagnostic.code})`);
    this.name = 'ManagedSemanticFailure';
  }
}

/** Current state of the investigation or the bytes of its exact completed artifact. */
export type ManagedSemanticOutcome =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'unavailable'; readonly diagnostic: ManagedSemanticDiagnostic }
  | {
      readonly kind: 'completed';
      readonly findings: Uint8Array;
      readonly turnId: string;
      readonly usage: {
        readonly inputTokens: number;
        readonly outputTokens: number;
        readonly totalTokens: number;
      } | null;
      readonly consumedCents: number | null;
    };

/** Runs, resumes and verifies the hosted semantic investigation. */
export interface ManagedSemanticDiscovery {
  start(input: ManagedSemanticInputs, signal: AbortSignal): Promise<ManagedSemanticReceipt>;
  stage(
    receipt: ManagedSemanticReceipt,
    input: ManagedSemanticInputs,
    signal: AbortSignal,
  ): Promise<'waiting' | 'submitted'>;
  observe(
    receipt: ManagedSemanticReceipt,
    authorize: ManagedSemanticInputs['authorize'],
    signal: AbortSignal,
  ): Promise<ManagedSemanticOutcome>;
  verifyInputs(
    receipt: ManagedSemanticReceipt,
    input: ManagedSemanticInputs,
    signal: AbortSignal,
  ): Promise<void>;
}

/** An exclusive session can be cleaned up once its output has been retrieved. */
export interface IsolatedManagedSemanticDiscovery extends ManagedSemanticDiscovery {
  cleanup(input: {
    readonly fingerprint: string;
    readonly receipt?: ManagedSemanticReceipt;
    readonly cancel: boolean;
    readonly signal: AbortSignal;
  }): Promise<'deleted' | 'unconfirmed'>;
}

export const managedReasoningEfforts = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;
export type ManagedReasoningEffort = (typeof managedReasoningEfforts)[number];
