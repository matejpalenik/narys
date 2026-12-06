import type { GitHubSignal, TrackedIntegration } from '../domain/integration';

/** A persisted scan working set. Signals newer than the watermark must remain outstanding. */
export interface IntegrationScanLease {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly trackedBranch?: string;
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
