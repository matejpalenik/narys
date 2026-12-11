/** Full first-parent branch revisions immediately surrounding a supported interval. */
export interface IntegrationRevisions {
  readonly before: string;
  readonly after: string;
}

/** The specific GitHub App installation and private workspace configured for intake. */
export interface GitHubIntakeTarget {
  readonly installationId: string;
  readonly repositoryId: string;
  readonly workspaceId: string;
  readonly trackedBranch?: string;
}

/** Accepted GitHub event types after signature and target validation. */
export const GitHubSignalKind = Object.freeze({
  mergedPr: 'merged-pr',
  branchPush: 'branch-push',
} as const);

interface GitHubSignalIdentity {
  readonly workspaceId: string;
  readonly deliveryId: string;
  readonly repositoryId: string;
  readonly installationId: string;
  readonly branch: string;
}

export type GitHubSignal = GitHubSignalIdentity &
  (
    | {
        readonly kind: typeof GitHubSignalKind.mergedPr;
        readonly number: number;
        readonly mergeCommit?: string;
      }
    | {
        readonly kind: typeof GitHubSignalKind.branchPush;
        readonly revisions: IntegrationRevisions;
        readonly forced: boolean;
      }
  );

/** A verified comparison is attributed only where branch and PR records corroborate it. */
export type IntegrationAttribution =
  | {
      readonly kind: 'pull-request';
      readonly number: number;
      readonly title: string;
      readonly url: string;
    }
  | { readonly kind: 'branch'; readonly reason: string };

/** Existing source material that can help explain or check this particular change. */
export interface IntegrationRecord {
  readonly source: string;
  readonly text: string;
  readonly url: string;
}

/** An exact branch interval awaiting source-backed architectural analysis. */
export interface TrackedIntegration {
  readonly revisions: IntegrationRevisions;
  /** Exact merge-base and head of a verified pull request, independent of branch landing. */
  readonly comparisonRevisions?: IntegrationRevisions;
  readonly attribution: IntegrationAttribution;
  readonly records: readonly IntegrationRecord[];
  readonly branch: string;
  readonly committedAt: string;
  /** Verified first-parent commits inside this interval, excluding the before boundary. */
  readonly commits?: readonly string[];
}
