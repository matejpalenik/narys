import type {
  AnalysisRunReference,
  ArtifactDigest,
  IndexedRevision,
} from './repository-analysis-contract';
import type { AnalysisPhase, AnalysisScopeStatus } from '../domain/repository-analysis';
import type { SourceEvidence, StartingMap } from '../domain/observations';

/** Identifies the immutable project assignment in a new local task attempt. */
export interface PinnedProjectAssignment {
  readonly version: 3;
  readonly manifest: ArtifactDigest;
}

/** Accounts for a tracked input that could not be staged in its investigation. */
export interface InvestigationGap {
  readonly path: string;
  readonly reason: 'source-unavailable' | 'source-file-limit' | 'source-bundle-limit';
}

/** A checked import neighborhood to revisit together without claiming source ownership again. */
export interface InvestigationFollowUp {
  readonly key: string;
  readonly seed: string;
  readonly paths: readonly string[];
  /** Narrows managed work to the one seed that was left unfinished by its turn. */
  readonly kind?: 'continuation' | 'candidates';
  /** Page of scoped candidate occurrences to include in the next request. */
  readonly candidatePage?: number;
  /** Original seed identities retained by a narrowed continuation. */
  readonly seeds?: readonly InvestigationSeed[];
}

/** Identifies owned work in a pinned project, with an anchor for a written binding. */
export interface InvestigationSeed {
  readonly id: string;
  readonly path: string;
  readonly anchor?: {
    readonly kind: 'entry-point' | 'binding';
    readonly startByte: number;
    readonly endByte: number;
  };
}

/** Retains the disposition of each assigned seed in the verified task receipt. */
export interface InvestigationDisposition {
  readonly seedId: string;
  readonly kind: 'checked' | 'pending' | 'gap';
  readonly reason?: string;
}

/** Binds a hosted child task to a project, its ordered source cursor, and owned paths. */
export interface InvestigationAssignment {
  readonly projectScopeId: string;
  readonly ordinal: number;
  readonly sourceOffset: number;
  readonly nextSourceOffset: number;
  readonly exhausted: boolean;
  readonly ownedPaths: readonly string[];
  readonly seeds?: readonly InvestigationSeed[];
  readonly gaps: readonly InvestigationGap[];
  /** Follow-ups discovered while assigning this batch of primary source. */
  readonly followUps?: readonly InvestigationFollowUp[];
  /** The binding being checked by this child, when it owns no new files. */
  readonly followUp?: InvestigationFollowUp;
}

/** Locates pending project work and remembers the first terminal coverage gap. */
export interface InvestigationProgress {
  /** Identifies plans that retain paged work and turn continuations. */
  readonly version?: 2;
  readonly ordinal: number;
  readonly sourceOffset: number;
  readonly firstGap: string | null;
  readonly initialGap?: string | null | undefined;
  readonly plan?: ArtifactDigest;
  readonly preparation?: PreparationCheckpoint | undefined;
  readonly skippedReads?: readonly PreparationCheckpoint[];
  /** Saved in the same transaction as the outcome that scheduled these bindings. */
  readonly followUps?: readonly InvestigationFollowUp[];
}

/** Identifies the source read and the seed that needs it before making the request. */
export interface PreparationRead {
  readonly path: string;
  readonly seed: string;
  readonly kind: 'primary' | 'context' | 'follow-up';
}

/** Fences a source read to one plan and bounded original-offset window. */
export interface PreparationCheckpoint {
  readonly plan: ArtifactDigest;
  readonly ordinal: number;
  readonly sourceOffset: number;
  readonly windowEnd: number;
  readonly sourceCount: number;
  readonly readOffset?: number;
  readonly followUpKey?: string;
  readonly read: PreparationRead;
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
  readonly investigation?: InvestigationAssignment;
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

/** A terminal semantic gap on a checked assignment member. */
export interface ExtractionPathCoverage {
  readonly path: string;
  readonly phase: typeof AnalysisPhase.Extraction | typeof AnalysisPhase.Verification;
  readonly status: typeof AnalysisScopeStatus.Unexamined | typeof AnalysisScopeStatus.Unresolved;
  readonly reason: string;
  readonly binding?: string;
}

/** Identifies the exact checked binding whose active gap can be closed. */
export interface ResolvedBinding {
  readonly key: string;
  readonly projectScopeId: string;
  readonly path: string;
}

/** Holds the complete admitted graph and the specific provisional gaps it closes. */
export interface ComposedExtraction {
  readonly map: StartingMap | null;
  readonly resolvedBindings: readonly ResolvedBinding[];
}

/** Pinned bytes and coordinates admitted in one investigation before project composition. */
export type AssignedSourceSpan = Omit<SourceEvidence, 'claimId' | 'scopeId'> & {
  readonly startByte: number;
  readonly endByte: number;
};

/** Checked local endpoint of a possible cross-project call. */
export type CrossProjectEvidence =
  | {
      readonly kind: 'invocation';
      readonly call: AssignedSourceSpan;
      readonly reference: AssignedSourceSpan;
      readonly written: string;
      readonly key: string;
    }
  | { readonly kind: 'declaration'; readonly declaration: AssignedSourceSpan };

/** Pairs checked endpoint records with their original project and release fences. */
export interface CrossProjectRecord {
  readonly attempt: TaskAttempt;
  readonly evidence: readonly CrossProjectEvidence[];
}

/** Gives matching terminal path dispositions one stable group within a receipt. */
export function extractionPathCoverageGroups(
  id: string,
  coverage: readonly ExtractionPathCoverage[],
) {
  return [
    ...Map.groupBy(coverage, ({ phase, status, reason, binding }) =>
      JSON.stringify([phase, status, reason, binding]),
    ).values(),
  ].flatMap((paths, ordinal) => {
    const first = paths[0];
    return first
      ? [
          {
            id: first.binding ? `binding-${first.binding}` : `${id}:coverage:${ordinal}`,
            ...first,
            paths: [...new Set(paths.map(({ path }) => path))],
          },
        ]
      : [];
  });
}

/** Holds one scope's resumable task and admitted output. */
export interface ExtractionScope extends ExtractionCoverage {
  readonly root: string;
  readonly index: ArtifactDigest | null;
  readonly investigationProgress?: InvestigationProgress;
  /** Transient membership used once when the store seals a new project plan. */
  readonly pendingPaths?: readonly string[];
  readonly pathCoverage?: readonly ExtractionPathCoverage[];
  readonly resolvedBindings?: readonly ResolvedBinding[];
  /** Pending work recorded atomically with this investigation's outcome. */
  readonly continuedInvestigations?: readonly InvestigationFollowUp[];
  readonly dispositions?: readonly InvestigationDisposition[];
  /** Holds the exact pre-attempt read on an immutable expired receipt. */
  readonly expiredPreparation?: PreparationCheckpoint | undefined;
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
    /** Acknowledged paths saved before the selection turn was submitted. */
    readonly staging?: ManagedStagingCheckpoint;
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
  /** Persists the active source read without releasing the current lease. */
  savePreparation?(input: SavePreparationCheckpoint): boolean;
  /** Reconciles verified bindings in a bounded transaction before staging any graph. */
  reconcileComposedCoverage?(input: ReconcileComposedCoverage): 'unchanged' | 'saved' | 'stale';
  /** Commits a project's next cursor and the terminal child receipt under the same lease. */
  saveInvestigation?(input: SaveInvestigationCheckpoint): boolean;
  /** Reads terminal child outcomes from the leased run for first-map composition. */
  investigationOutcomes?(lease: ExtractionLease): readonly ExtractionScope[];
  /** Advances one bounded projection batch and observes an existing seal after restart. */
  stageProjection(input: PrepareExtractionPublication): 'pending' | 'ready' | 'stale';
  /** Commits checked scope outcomes and an optional immutable graph together. */
  publish(
    lease: ExtractionLease,
    scopes: readonly ExtractionScope[],
    map: StartingMap | null,
    graph: ArtifactDigest,
    coverage: ArtifactDigest,
  ): boolean;
}

/** Fences the closure of exact checked binding gaps to the current unpublished run. */
export interface ReconcileComposedCoverage {
  readonly lease: ExtractionLease;
  readonly resolvedBindings: readonly ResolvedBinding[];
}

/** Associates the next source read with the leased project's expected cursor. */
export interface SavePreparationCheckpoint {
  readonly lease: ExtractionLease;
  readonly project: ExtractionScope;
  readonly checkpoint: PreparationCheckpoint;
}

/** Binds an invisible first-map projection to one complete extraction plan and lease. */
export interface PrepareExtractionPublication {
  readonly lease: ExtractionLease;
  readonly map: StartingMap;
  readonly graph: ArtifactDigest;
  readonly coverage: ArtifactDigest;
}

/** Identifies the expected project cursor and its terminal investigation disposition. */
export interface SaveInvestigationCheckpoint {
  readonly lease: ExtractionLease;
  readonly scopes: readonly ExtractionScope[];
  readonly project: ExtractionScope;
  readonly outcome: ExtractionScope;
  readonly nextDueAt: number;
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
      readonly pathCoverage?: readonly ExtractionPathCoverage[];
      readonly resolvedBindings?: readonly ResolvedBinding[];
      /** Assigned paths whose turn did not complete their examination. */
      readonly continuationPaths?: readonly string[];
      readonly dispositions?: readonly InvestigationDisposition[];
    }
  | { readonly kind: 'rejected'; readonly reasonCode: string };

/** Prepares exact task input and validates candidates against it. */
export interface ExtractionProtocol {
  /** Indicates that a pending legacy plan requires an operator-controlled restart. */
  readonly requiresInvestigationPlan?: true;
  /** Indicates that a pre-repair unfinished investigation requires a same-pin restart. */
  readonly requiresSealedPreparation?: true | undefined;
  /** Holds earlier in-flight plans that cannot retain paged continuation work. */
  readonly requiresPagedPlan?: true | undefined;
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
    beforeSourceRead?: (checkpoint: PreparationCheckpoint) => void,
  ): Promise<TaskAttempt>;
  /** Resolves the affected read on expiry from worker-local state only. */
  expirePreparation?(
    indexed: IndexedRevision,
    scope: ExtractionScope,
  ): Promise<PreparationCheckpoint | undefined>;
  /** Seals a narrower assignment using only source authorized for the unfinished attempt. */
  continueInvestigation?(
    attempt: TaskAttempt,
    paths: readonly string[],
  ): Promise<readonly InvestigationFollowUp[]>;
  acceptSelection(input: CheckExtractionCandidate, signal: AbortSignal): Promise<boolean>;
  check(input: CheckExtractionCandidate, signal: AbortSignal): Promise<ExtractionAdmissionResult>;
  compose(
    indexed: IndexedRevision,
    scopes: readonly ExtractionScope[],
  ): Promise<ComposedExtraction>;
}

/** Identifies the only output path permitted by the approved task contract. */
export function extractionOutputPath(attempt: TaskAttempt): string {
  return `/workspace/outputs/${attempt.mode === 'select' ? 'selection' : `fragment-${attempt.taskId}`}.json`;
}
