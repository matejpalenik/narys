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
  readonly kind?: 'continuation' | 'candidates' | 'binding';
  /** One source-supported invocation identity per unresolved relationship. */
  readonly bindingKeys?: readonly string[];
  /** Compatible work for the same missing target can share the next assignment. */
  readonly bindingTarget?: string;
  readonly pathBytes?: Readonly<Record<string, number>>;
  /** Page of scoped candidate occurrences to include in the next request. */
  readonly candidatePage?: number;
  /** Original seed identities retained by a narrowed continuation. */
  readonly seeds?: readonly InvestigationSeed[];
  /** Previously assigned ranges still needed to finish this work. */
  readonly ranges?: readonly AssignedSourceRange[];
}

/** Identifies owned work in a pinned project, with an anchor for a written binding. */
export interface InvestigationSeed {
  readonly id: string;
  readonly path: string;
  readonly anchor?: {
    readonly kind: 'entry-point' | 'binding' | 'source-region';
    readonly startByte: number;
    readonly endByte: number;
  };
}

/** Locates a staged UTF-8 segment in an original pinned blob. */
export interface AssignedSourceRange {
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly fileSha256: string;
}

/** A missing evidence role located independently in the current pinned assignment. */
export interface RequiredClaimEvidence {
  readonly candidateKey: string;
  readonly ruleId: string;
  readonly owner: 'source' | 'target' | 'relationship';
  readonly role: string;
  readonly region: AssignedSourceRange;
}

/** A reusable reference to an independently admitted fact. */
export interface AcceptedClaimReference {
  readonly id: string;
  readonly ruleId: string;
  readonly sourceId: string;
  readonly targetId: string;
}

/** Describes why a local proposal made no contribution to the map. */
export interface DeclinedClaim {
  readonly localId: string;
  readonly ruleId: string;
  readonly reason:
    | 'rule-unavailable'
    | 'incompatible-endpoints'
    | 'invalid-source-span'
    | 'missing-evidence-role'
    | 'binding-unproved'
    | 'conflicting-evidence';
  readonly missingEvidence?: readonly RequiredClaimEvidence[];
}

/** Stores admitted IDs and declined candidates alongside the immutable checked result. */
export interface SingleSessionDecisions {
  readonly accepted: readonly AcceptedClaimReference[];
  readonly declined: readonly DeclinedClaim[];
  readonly resolvedCandidateKeys: readonly string[];
  readonly seedProgress?: readonly CheckedSeedProgress[];
}

/** References admitted occurrences that establish progress on the exact assigned seed. */
export interface CheckedSeedProgress {
  readonly seedId: string;
  readonly claimIds: readonly string[];
}

/** Machine-readable explanations for incomplete coverage proposed by the extractor. */
export const incompleteCoverageReasons = [
  'unfinished-analysis',
  'tool-budget',
  'output-budget',
  'binding-unproved',
  'unsupported-construct',
  'input-unavailable',
] as const;

/** Remembers which unchanged frontier has already received a focused correction. */
export interface SingleSessionProgress {
  readonly proofProfile: ArtifactDigest;
  readonly lastWorkContext?: ArtifactDigest;
  readonly frontier?: ArtifactDigest;
  readonly correctiveTurnFor?: ArtifactDigest;
  /** The queued continuation that should receive the correction instructions. */
  readonly correctiveWorkKey?: string;
  /** Checked occurrences already credited toward seeds that still need work. */
  readonly seedProgress?: readonly CheckedSeedProgress[];
  readonly missingEvidence?: readonly RequiredClaimEvidence[];
}

/** Reuses contents of checked receipts from this run and project only. */
export interface SingleSessionWorkFrontier {
  checkedDecisionArtifacts(): Iterable<ArtifactDigest>;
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
  /** Byte offset of unfinished source at the next path cursor. */
  readonly nextSourceByteOffset?: number;
  readonly exhausted: boolean;
  readonly ownedPaths: readonly string[];
  /** Includes complete files and split files that this assignment owns. */
  readonly ownedRanges?: readonly AssignedSourceRange[];
  readonly seeds?: readonly InvestigationSeed[];
  readonly gaps: readonly InvestigationGap[];
  readonly ranges?: readonly AssignedSourceRange[];
  /** Follow-ups discovered while assigning this batch of primary source. */
  readonly followUps?: readonly InvestigationFollowUp[];
  /** The binding being checked by this child, when it owns no new files. */
  readonly followUp?: InvestigationFollowUp;
}

/** Locates pending project work and remembers the first terminal coverage gap. */
export interface InvestigationProgress {
  /** Identifies plans that retain paged work and turn continuations. */
  readonly version?: 2 | 3;
  readonly ordinal: number;
  readonly sourceOffset: number;
  readonly sourceByteOffset?: number;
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
  /** Binds a checked ontology selection to this project's pinned analysis inputs. */
  readonly selectionProfileKey?: ArtifactDigest;
  readonly sourceComplete: boolean;
  /** Marks a request prepared from a manifest with exact compiler membership. */
  readonly compilerAssignmentVersion?: 2;
  readonly assignment?: PinnedProjectAssignment;
  readonly investigation?: InvestigationAssignment;
  /** References the bounded, pinned source bytes prepared for staging. */
  readonly sourceBundle?: ArtifactDigest;
  /** Stable only for the lifetime of one sealed project session. */
  readonly projectSessionKey?: string;
  readonly workContext?: ArtifactDigest;
  readonly proofProfile?: ArtifactDigest;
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
  readonly sourceIntents?: readonly SourceUploadIntent[];
}

/** Identifies a sealed source file whose staging acknowledgment is still outstanding. */
export interface SourceUploadIntent {
  readonly path: string;
  readonly sha256: ArtifactDigest;
  readonly byteLength: number;
  /** Reserves the bounded replay before sending it to the same environment. */
  readonly replayStarted?: true;
}

/** Retains the exact externally visible actions begun under a fenced SQLite lease. */
export interface ManagedDispatchCheckpoint {
  readonly reservationStartedAt?: number;
  readonly submissionStartedAt?: number;
  readonly staging?: ManagedStagingCheckpoint;
}

/** Reconciles session creation against a reservation recorded before the external call. */
export interface ManagedReservation {
  readonly startedAt?: number;
  readonly rememberStart: () => void;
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

/** Reports a conclusive remote failure separately from temporary transport failures. */
export class ManagedAttemptFailed extends Error {
  constructor(
    readonly reasonCode: string,
    readonly retryable: boolean,
  ) {
    super(reasonCode);
  }
}

/** Exposes the next permitted probe without treating a billing block as failed source evidence. */
export class ManagedDestinationBlocked extends ManagedServiceUnavailable {
  constructor(retryDelayMs: number) {
    super(retryDelayMs);
  }
}

/** Owns the managed session lifecycle without leaking provider types. */
export interface ManagedExtractionPort {
  /** Finds or creates an input-free session for this attempt's opaque metadata key. */
  reserve(
    attempt: TaskAttempt,
    signal: AbortSignal,
    reservation?: ManagedReservation,
  ): Promise<string>;
  /** Advances bounded staging or submits a single root turn with the persisted submission key. */
  start(input: {
    readonly attempt: TaskAttempt;
    readonly sessionId: string;
    readonly signal: AbortSignal;
    readonly staging?: ManagedStagingCheckpoint | null;
    readonly rememberStaging?: (checkpoint: ManagedStagingCheckpoint) => void;
    readonly submissionStartedAt?: number;
    readonly rememberSubmission?: () => void;
  }): Promise<ManagedTurn | undefined>;
  /** Observes the exact recorded root turn and retrieves its expected artifact. */
  observe(turn: ManagedTurn, signal: AbortSignal, attempt?: TaskAttempt): Promise<ManagedOutcome>;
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
  readonly singleSessionProgress?: SingleSessionProgress;
  readonly decisionArtifact?: ArtifactDigest;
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
  readonly projectSessionKey?: string | undefined;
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
  /** The current discovery page, or the next due project once discovery is sealed. */
  readonly mapping?: {
    readonly cursor: MappingDiscoveryCursor | null;
    readonly nextDueAt: number | null;
  };
}

/** Points to the next project or unopened source path on that project's pinned plan. */
export interface MappingDiscoveryCursor {
  readonly project: number;
  readonly remainder?: {
    readonly scopeId: string;
    readonly plan: ArtifactDigest;
    readonly offset: number;
    readonly workOffset: number;
  };
}

/** Commits one project or a bounded page of its eligible source ownership. */
export interface MappingDiscoveryPage {
  readonly scope?: ExtractionScope;
  readonly owner?: string;
  readonly paths: readonly string[];
  readonly work?: readonly InvestigationFollowUp[];
  readonly workOffset?: number;
  readonly next: MappingDiscoveryCursor | null;
}

/** Separates candidate processing from atomic SQLite state and publication. */
export interface ExtractionStore {
  /** Claims one due indexed revision. */
  lease(now: number, registry: ArtifactDigest, workspaceId?: string): ExtractionLease | undefined;
  /** Saves a checkpoint and releases the lease. */
  save(lease: ExtractionLease, scopes: readonly ExtractionScope[] | null, due: number): boolean;
  /** Saves the discovered ownership and its continuation together. */
  saveDiscovery?(lease: ExtractionLease, page: MappingDiscoveryPage, now: number): boolean;
  /** Persists the active source read without releasing the current lease. */
  savePreparation?(input: SavePreparationCheckpoint): boolean;
  /** Loads only the journal for the same attempt and immutable request. */
  dispatchCheckpoint?(
    lease: ExtractionLease,
    attempt: TaskAttempt,
  ): ManagedDispatchCheckpoint | undefined;
  /** Retains observed acknowledgments and preflight intent before a remote effect. */
  saveDispatchCheckpoint?(input: SaveDispatchCheckpoint): boolean;
  /** Retrieves the persisted retry time for the configured hosted destination. */
  providerRetryAt?(): number | undefined;
  /** Suppresses additional sends after an observed provider usage block. */
  blockProvider?(lease: ExtractionLease, retryAt: number): void;
  /** Reconciles verified bindings in a bounded transaction before staging any graph. */
  reconcileComposedCoverage?(input: ReconcileComposedCoverage): 'unchanged' | 'saved' | 'stale';
  /** Commits a project's next cursor and the terminal child receipt under the same lease. */
  saveInvestigation?(input: SaveInvestigationCheckpoint): boolean;
  /** Reads terminal child outcomes from the leased run for first-map composition. */
  investigationOutcomes?(lease: ExtractionLease): Iterable<ExtractionScope>;
  singleSessionWork?(
    lease: ExtractionLease,
    project: ExtractionScope,
  ): SingleSessionWorkFrontier | undefined;
  /** Advances one private graph checkpoint, or promotes its final sealed generation. */
  composePage?(
    lease: ExtractionLease,
    protocol: ExtractionProtocol,
    now: number,
    signal: AbortSignal,
  ): Promise<void>;
  /** Resumes an existing private projection at the same run and workspace revision. */
  pendingProjection?(
    lease: ExtractionLease,
  ): Pick<PrepareExtractionPublication, 'graph' | 'coverage'> | undefined;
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

/** Commits the attempt journal without releasing the lease that guards the remote action. */
export interface SaveDispatchCheckpoint {
  readonly lease: ExtractionLease;
  readonly attempt: TaskAttempt;
  readonly checkpoint: ManagedDispatchCheckpoint;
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
      readonly bindingInvestigations?: readonly InvestigationFollowUp[];
      readonly dispositions?: readonly InvestigationDisposition[];
      readonly decisionArtifact?: ArtifactDigest;
      readonly missingEvidence?: readonly RequiredClaimEvidence[];
      readonly resolvedCandidateKeys?: readonly string[];
      readonly seedProgress?: readonly CheckedSeedProgress[];
    }
  | { readonly kind: 'rejected'; readonly reasonCode: string };

/** Prepares exact task input and validates candidates against it. */
export interface ExtractionProtocol {
  /** Identifies the current worker-owned proof rules used by single-session work. */
  readonly singleSessionProofProfile?: ArtifactDigest | undefined;
  /** Indicates that a pending legacy plan requires an operator-controlled restart. */
  readonly requiresInvestigationPlan?: true;
  /** Indicates that a pre-repair unfinished investigation requires a same-pin restart. */
  readonly requiresSealedPreparation?: true | undefined;
  /** Holds earlier in-flight plans that cannot retain paged continuation work. */
  readonly requiresPagedPlan?: true | undefined;
  /** Holds unfinished whole-file plans before changing their assignment format. */
  readonly requiresBatchedPlan?: true | undefined;
  plan(indexed: IndexedRevision, signal: AbortSignal): Promise<readonly ExtractionScope[]>;
  /** Returns a bounded page from the accepted index and pinned policy. */
  readonly discover?:
    | ((
        indexed: IndexedRevision,
        cursor: MappingDiscoveryCursor,
        signal: AbortSignal,
      ) => Promise<MappingDiscoveryPage>)
    | undefined;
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
    frontier?: SingleSessionWorkFrontier,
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
    proof?: readonly RequiredClaimEvidence[],
    seedIds?: readonly string[],
  ): Promise<readonly InvestigationFollowUp[]>;
  acceptSelection(input: CheckExtractionCandidate, signal: AbortSignal): Promise<boolean>;
  check(input: CheckExtractionCandidate, signal: AbortSignal): Promise<ExtractionAdmissionResult>;
  compose(indexed: IndexedRevision, scopes: Iterable<ExtractionScope>): Promise<ComposedExtraction>;
  /** Loads an already composed private generation by its immutable artifact identity. */
  restoreComposed?(graph: ArtifactDigest): Promise<StartingMap>;
  /** Loads one admitted investigation and its checked cross-assignment evidence. */
  readFragment?(
    indexed: IndexedRevision,
    records: ArtifactDigest,
  ): Promise<
    StartingMap & {
      readonly crossProjectEvidence?: readonly CrossProjectEvidence[];
    }
  >;
  /** Finds pinned compiler leads for one invocation. */
  joinTargets?(
    indexed: IndexedRevision,
    invocation: CrossProjectRecord,
  ): Promise<readonly string[]>;
  /** Checks whether one proposed cross-project binding is supported by both assignments. */
  joinFragments?(
    indexed: IndexedRevision,
    records: readonly CrossProjectRecord[],
    signal?: AbortSignal,
  ): Promise<
    | {
        readonly map: StartingMap | null;
        readonly resolvedBindings: readonly (ResolvedBinding & {
          readonly relationshipId: string;
        })[];
      }
    | undefined
  >;
}

/** Identifies the only output path permitted by the approved task contract. */
export function extractionOutputPath(attempt: TaskAttempt): string {
  const directory = attempt.projectSessionKey ? `outputs/${attempt.attemptId}` : 'outputs';
  return `/workspace/${directory}/${attempt.mode === 'select' ? 'selection' : `fragment-${attempt.taskId}`}.json`;
}

/** Locates the request without overwriting an earlier turn's inputs in a reused session. */
export function extractionRequestPath(attempt: TaskAttempt): string {
  return attempt.projectSessionKey
    ? `/workspace/inputs/tasks/${attempt.attemptId}/request.json`
    : '/workspace/inputs/request.json';
}
