import type {
  AcceptedIntegration,
  GitHubSignal,
  IntegrationSourceAssertion,
  IntegrationSourceComparison,
  TrackedIntegration,
} from '../domain/integration';
import type { Observation, StartingMap } from '../domain/observations';
import type { MergeComparisonView } from '../view-contract';
import type { SourceCodeRepositoryDescriptor, RepositoryReadFile } from './repository-reader';

/** A persisted scan working set. Signals newer than the watermark must remain outstanding. */
export interface IntegrationScanLease {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly frontier: string;
  readonly token: string;
  readonly watermark: number;
  /** The last interval probed by a completed attribution retry batch. */
  readonly attributionCursor: string | null;
  readonly signals: readonly GitHubSignal[];
  readonly newSignals: readonly GitHubSignal[];
  readonly known: readonly TrackedIntegration[];
}

/** The integrations a scan verified on the tracked branch, and its newly pinned frontier. */
export interface IntegrationDiscovery {
  readonly frontier: string;
  readonly integrations: readonly TrackedIntegration[];
  readonly gap?: string;
  /** Advances the retry position only when a batch finishes. */
  readonly attributionCursor?: string;
}

/** Worker access to GitHub history and immutable source. */
export interface IntegrationRepository {
  discover(lease: IntegrationScanLease, signal: AbortSignal): Promise<IntegrationDiscovery>;
  readIntegrationAt(input: ReadIntegrationAt): Promise<readonly RepositoryReadFile[]>;
}

/** Limits comparison source and related source context at one explicit commit. */
export interface ReadIntegrationAt {
  readonly repositoryId: string;
  readonly path: string;
  readonly revision: string;
  readonly signal: AbortSignal;
}

/** A claim token for one independently analyzed branch interval. */
export interface IntegrationAnalysisLease {
  readonly id: string;
  readonly workspaceId: string;
  readonly token: string;
  readonly attempt: number;
  readonly integration: TrackedIntegration;
  readonly repository: SourceCodeRepositoryDescriptor;
  readonly path: string;
  readonly recheck?: RecordedIntegrationChecks;
  readonly enrichment?: IntegrationAttributionEnrichment;
}

/** Carries pinned inputs forward when adding PR records to a published branch comparison. */
export interface IntegrationAttributionEnrichment {
  readonly before: StartingMap;
  readonly after: StartingMap;
  readonly assertions: readonly IntegrationSourceAssertion[];
}

/** Original checked record input used to refresh only a previously isolated area map. */
export interface RecordedIntegrationChecks {
  readonly assertions: readonly IntegrationSourceAssertion[];
  readonly unresolved: readonly Observation[];
}

/** Couples a checked comparison, accepted transition and the lease/version they were built under. */
export interface CommitIntegration {
  readonly lease: IntegrationAnalysisLease;
  readonly transition: AcceptedIntegration;
  readonly presentation?: MergeComparisonView;
  readonly recordedChecks?: RecordedIntegrationChecks;
  readonly expectedVersion: number;
  readonly now: number;
}

/** Minimal durable worker operations for receipt, discovery, and independent interval recovery. */
export interface MergeOperations {
  recordDelivery(signal: GitHubSignal, now: number): void;
  claimScan(workspaceId: string, now: number): IntegrationScanLease | undefined;
  finishScan(lease: IntegrationScanLease, discovery: IntegrationDiscovery, now: number): boolean;
  failScan(lease: IntegrationScanLease, now: number): void;
  claimAnalysis(workspaceId: string, now: number): IntegrationAnalysisLease | undefined;
  failAnalysis(lease: IntegrationAnalysisLease, reason: string, now: number): void;
}

/** Commits an aggregate-approved comparison only while the relevant persistence guards hold. */
export interface MergePublicationWriter {
  commitPublication(input: CommitIntegration): 'saved' | 'conflict' | 'lease-lost';
}

/** Supplies exact repository source and record assertions to the independent comparison checker. */
export interface CheckIntegrationSource {
  readonly repository: SourceCodeRepositoryDescriptor;
  readonly workspaceId: string;
  readonly selectedPath: string;
  readonly before: PinnedIntegrationSource;
  readonly after: PinnedIntegrationSource;
  readonly recordedClaims: readonly IntegrationSourceAssertion[];
  readonly priorMap?: StartingMap;
  /** The already published after map for the same revision pair, when enriching attribution. */
  readonly publishedAfter?: StartingMap;
}

interface PinnedIntegrationSource {
  readonly revision: string;
  readonly files: readonly RepositoryReadFile[];
}

export interface IntegrationSourceChecks {
  compare(input: CheckIntegrationSource): Promise<IntegrationSourceComparison>;
}
