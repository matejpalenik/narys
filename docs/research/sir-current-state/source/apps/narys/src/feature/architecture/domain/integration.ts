import type { StartingMap } from './observations';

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
  readonly attribution: IntegrationAttribution;
  readonly records: readonly IntegrationRecord[];
  readonly branch: string;
  readonly committedAt: string;
  /** Verified first-parent commits inside this interval, excluding the before boundary. */
  readonly commits?: readonly string[];
}

/** Identifies how a checked element or relationship differs across the interval. */
export const ArchitectureChangeKind = Object.freeze({
  added: 'added',
  removed: 'removed',
  modified: 'modified',
} as const);

export interface ArchitectureChange {
  readonly kind: (typeof ArchitectureChangeKind)[keyof typeof ArchitectureChangeKind];
  readonly subjectId: string;
  readonly claimId: string;
}

interface OwnerClaim {
  readonly owner: string;
  readonly claimId: string;
}

/** Pins the former and new architectural owners to decisive claims on their own sides. */
export interface ResponsibilityChange {
  readonly before: OwnerClaim;
  readonly after: OwnerClaim;
}

/** Labels behaviour affected by an architecture change, with its observation in the after map. */
export interface AffectedBehavior {
  readonly scopeId: string;
  readonly label: string;
  readonly claimId: string;
}

/** Carries independently checked claims for one branch comparison through publication. */
export interface IntegrationSourceComparison {
  readonly before: StartingMap;
  readonly after: StartingMap;
  readonly areaAfter?: StartingMap;
  readonly changes: readonly ArchitectureChange[];
  readonly responsibilityChanges: readonly ResponsibilityChange[];
  readonly affectedBehavior: readonly AffectedBehavior[];
  readonly complete: boolean;
}

/** An aggregate-approved comparison and its permission to advance only from its own before revision. */
export interface AcceptedIntegration {
  readonly analysis: IntegrationSourceComparison;
  readonly revisions: IntegrationRevisions;
  readonly advancesMap: boolean;
}

/** A recorded source assertion that the fixed checker can corroborate or contradict. */
export const IntegrationSourceAssertionKind = Object.freeze({
  defaultSerializer: 'default-serializer',
  call: 'call',
  unconfirmed: 'unconfirmed',
} as const);

export type IntegrationSourceAssertion =
  | {
      readonly kind: typeof IntegrationSourceAssertionKind.defaultSerializer;
      readonly serializer: string;
      readonly quotation?: string;
    }
  | {
      readonly kind: typeof IntegrationSourceAssertionKind.call;
      readonly side: 'before' | 'after';
      readonly path: string;
      readonly owner: string;
      readonly callee: string;
      readonly expected: 'present' | 'absent';
      readonly quotation: string;
    }
  | {
      readonly kind: typeof IntegrationSourceAssertionKind.unconfirmed;
      readonly side: 'before' | 'after';
      readonly path: string;
      readonly owner: string;
      readonly quotation: string;
    };
