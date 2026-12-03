import type {
  AnalysisRunReference,
  ArtifactDigest,
  IndexedRevision,
} from './repository-analysis-contract';
import type { AnalysisPhase, AnalysisScopeStatus } from '../domain/repository-analysis';
import type { StartingMap } from '../domain/observations';

/** Identifies the immutable project assignment in a new local task attempt. */
export interface PinnedProjectAssignment {
  readonly version: 3;
  readonly manifest: ArtifactDigest;
}

/** Identifies one scoped task attempt and the exact prepared request. */
export interface TaskAttempt {
  readonly run: AnalysisRunReference;
  readonly scopeId: string;
  readonly taskId: string;
  readonly attemptId: string;
  readonly mode: 'select' | 'extract';
  readonly request: ArtifactDigest;
  readonly submissionKey: string;
  readonly selection: ArtifactDigest | null;
  readonly sourceComplete: boolean;
  /** Marks a request prepared from a manifest with exact compiler membership. */
  readonly compilerAssignmentVersion?: 2;
  readonly assignment?: PinnedProjectAssignment;
  /** References the bounded, pinned source bytes prepared for staging. */
  readonly sourceBundle?: ArtifactDigest;
}

/** Locates the one managed turn allowed to satisfy an attempt. */
export interface ManagedTurn {
  readonly sessionId: string;
  readonly turnId: string;
  readonly artifactPath: string;
}

/** Records successful uploads to the environment assigned to the current attempt. */
export interface ManagedStagingCheckpoint {
  readonly environmentId: string;
  readonly uploadedPaths: readonly string[];
}

/** Separates waiting, completed artifacts and terminal service outcomes. */
export type ManagedOutcome =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'completed'; readonly artifact: ArtifactDigest }
  | { readonly kind: 'failed'; readonly retryable: boolean; readonly reasonCode: string };

/** Marks a provider transport condition that permits resuming the same task attempt. */
export class ManagedServiceUnavailable extends Error {
  constructor(
    readonly retryDelayMs: number,
    cause?: unknown,
  ) {
    super('Managed extraction service is temporarily unavailable.', { cause });
  }
}

/** Owns the managed session lifecycle without leaking provider types. */
export interface ManagedExtractionPort {
  /** Finds or creates an input-free session for this attempt's opaque metadata key. */
  reserve(attempt: TaskAttempt, signal: AbortSignal): Promise<string>;
  /** Advances bounded staging or submits a single root turn with the persisted submission key. */
  start(input: {
    readonly attempt: TaskAttempt;
    readonly sessionId: string;
    readonly signal: AbortSignal;
    readonly staging?: ManagedStagingCheckpoint | null;
    readonly rememberStaging?: (checkpoint: ManagedStagingCheckpoint) => void;
  }): Promise<ManagedTurn | undefined>;
  /** Observes the exact recorded root turn and retrieves its expected artifact. */
  observe(turn: ManagedTurn, signal: AbortSignal): Promise<ManagedOutcome>;
}

/** Identifies the terminal coverage outcome stored for one scope. */
export interface ExtractionCoverage {
  readonly id: string;
  readonly label: string;
  readonly phase: AnalysisPhase;
  readonly status: AnalysisScopeStatus;
  readonly reason: string | null;
}

/** Holds one scope's resumable task and admitted output. */
export interface ExtractionScope extends ExtractionCoverage {
  readonly root: string;
  readonly index: ArtifactDigest | null;
  readonly deadline: number;
  /** Indicates that this checkpoint was planned or reconciled against pinned policy. */
  readonly policyChecked?: true;
  /** Earliest next advance after transport backoff. */
  readonly retryAt?: number;
  readonly transportFailures?: number;
  /** Number of replacement turns reserved for this scope. */
  readonly recoveryAttempts?: number;
  readonly attempt: TaskAttempt | null;
  readonly sessionId: string | null;
  readonly staging?: ManagedStagingCheckpoint | null;
  readonly turnId: string | null;
  readonly records: ArtifactDigest | null;
  readonly outcome?: { readonly artifact: ArtifactDigest; readonly turn: ManagedTurn };
  readonly selectionOutcome?: {
    readonly attempt: TaskAttempt;
    readonly artifact: ArtifactDigest;
    readonly turn: ManagedTurn;
  };
}

/** Fences one advancement or publication against an indexed run and workspace version. */
export interface ExtractionLease {
  readonly indexed: IndexedRevision;
  readonly fence: string;
  readonly workspaceVersion: number;
  readonly scopes: readonly ExtractionScope[] | null;
}

/** Separates candidate processing from atomic SQLite state and publication. */
export interface ExtractionStore {
  /** Claims one due indexed revision. */
  lease(now: number, registry: ArtifactDigest, workspaceId?: string): ExtractionLease | undefined;
  /** Saves a checkpoint and releases the lease. */
  save(lease: ExtractionLease, scopes: readonly ExtractionScope[] | null, due: number): boolean;
  /** Commits checked scope outcomes and an optional immutable graph together. */
  publish(
    lease: ExtractionLease,
    scopes: readonly ExtractionScope[],
    map: StartingMap | null,
    graph: ArtifactDigest,
    coverage: ArtifactDigest,
  ): boolean;
}

/** Holds exact worker-local artifacts behind a content digest. */
export interface ExtractionArtifacts {
  read(digest: ArtifactDigest): Promise<Uint8Array>;
  write(bytes: Uint8Array): Promise<ArtifactDigest>;
}

/** Binds a completed root turn and downloaded bytes to their indexed revision. */
export interface CheckExtractionCandidate {
  readonly indexed: IndexedRevision;
  readonly attempt: TaskAttempt;
  readonly turn: ManagedTurn;
  readonly artifact: ArtifactDigest;
}

/** Only checked proposals may contribute map records. */
export type ExtractionAdmissionResult =
  | {
      readonly kind: 'admitted';
      readonly records: ArtifactDigest;
      readonly coverage: ArtifactDigest;
    }
  | { readonly kind: 'rejected'; readonly reasonCode: string };

/** Prepares exact task input and validates candidates against it. */
export interface ExtractionProtocol {
  plan(indexed: IndexedRevision, signal: AbortSignal): Promise<readonly ExtractionScope[]>;
  /** Applies pinned-policy compatibility to previously saved work. */
  reconcilePlan?(
    indexed: IndexedRevision,
    scopes: readonly ExtractionScope[],
    signal: AbortSignal,
  ): Promise<readonly ExtractionScope[]>;
  prepare(
    indexed: IndexedRevision,
    scope: ExtractionScope,
    selection: ArtifactDigest | null,
    signal: AbortSignal,
  ): Promise<TaskAttempt>;
  acceptSelection(input: CheckExtractionCandidate, signal: AbortSignal): Promise<boolean>;
  check(input: CheckExtractionCandidate, signal: AbortSignal): Promise<ExtractionAdmissionResult>;
  compose(
    indexed: IndexedRevision,
    scopes: readonly ExtractionScope[],
  ): Promise<StartingMap | null>;
}

/** Identifies the only output path permitted by the approved task contract. */
export function extractionOutputPath(attempt: TaskAttempt): string {
  return `/workspace/outputs/${attempt.mode === 'select' ? 'selection' : `fragment-${attempt.taskId}`}.json`;
}
