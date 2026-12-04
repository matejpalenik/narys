/** Identifies the pipeline phase associated with a scope outcome. */
export enum AnalysisPhase {
  Inventory = 'inventory',
  Index = 'index',
  Selection = 'selection',
  Extraction = 'extraction',
  Verification = 'verification',
}

/** Describes work progress or the evidence coverage established for a scope. */
export enum AnalysisScopeStatus {
  Queued = 'queued',
  Running = 'running',
  Checked = 'checked',
  Unresolved = 'unresolved',
  Unsupported = 'unsupported',
  Unexamined = 'unexamined',
  Failed = 'failed',
}

/** Identifies a terminal onboarding policy or configured directory outcome. */
export enum RepositoryPolicyCoverageReason {
  Unreadable = 'policy-unreadable',
  Invalid = 'configuration-invalid',
  DirectoryUnavailable = 'configured-directory-unavailable',
  NoSupportedProject = 'no-supported-project',
  NoEligibleProjects = 'no-eligible-projects',
  ReindexRequired = 'policy-reindex-required',
}

/** Identifies a branch name that can be resolved as an exact GitHub branch ref. */
export class TrackedBranch {
  private constructor(readonly value: string) {}

  /** Accepts a plain Git branch name, without revision expressions. */
  static decode(value: unknown): TrackedBranch | undefined {
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > 255 ||
      value.startsWith('-') ||
      value === '@' ||
      value === 'HEAD' ||
      value.startsWith('refs/') ||
      value.endsWith('.') ||
      value.includes('..') ||
      value.includes('@{') ||
      /[\s\u0000-\u001f\u007f~^:?*\[\\]/u.test(value) ||
      value
        .split('/')
        .some((part) => part.length === 0 || part.startsWith('.') || part.endsWith('.lock'))
    )
      return undefined;
    return new TrackedBranch(value);
  }
}

/** Preserves Git's object kind and identity, including non-regular tracked entries. */
export interface TrackedRepositoryEntry {
  readonly path: string;
  readonly mode: '040000' | '100644' | '100755' | '120000' | '160000';
  readonly objectId: string;
}

/** Reports the index outcome independently for one planned project or unsupported scope. */
export interface ProjectIndexCoverage {
  readonly project: string;
  readonly status: AnalysisScopeStatus;
  readonly reason:
    | 'missing-build-context'
    | 'unsupported-language'
    | 'outside-typescript-project'
    | 'excluded-by-narysignore'
    | 'index-unavailable'
    | RepositoryPolicyCoverageReason
    | null;
  readonly index: string | null;
  /** Tracked inventory keys associated with this specific index outcome. */
  readonly affectedPaths?: readonly string[];
}

/** Derives the stable identity shared by an index manifest and its durable run. */
export function projectIndexScopeId({ project, status, reason }: ProjectIndexCoverage): string {
  if (
    reason === RepositoryPolicyCoverageReason.Unreadable ||
    reason === RepositoryPolicyCoverageReason.Invalid
  )
    return `policy:${project}`;
  if (
    reason === RepositoryPolicyCoverageReason.DirectoryUnavailable ||
    reason === RepositoryPolicyCoverageReason.NoSupportedProject ||
    reason === RepositoryPolicyCoverageReason.NoEligibleProjects
  )
    return `${reason}:${project}`;
  if (status === AnalysisScopeStatus.Unsupported) return `unsupported:${project}`;
  if (reason === 'outside-typescript-project') return `unindexed-source:${project}`;
  if (reason === 'excluded-by-narysignore') return `excluded:${project}`;
  return `typescript:${project}`;
}
/** Selects the initial extraction workflow when a workspace accepts its first revision. */
export enum OnboardingMode {
  Batched = 'batched',
  SingleSession = 'single-session',
}
