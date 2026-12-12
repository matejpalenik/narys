/** Identifies why the worker cannot apply the pinned repository analysis policy. */
export const RepositoryPolicyCoverageReason = Object.freeze({
  Unreadable: 'policy-unreadable',
  Invalid: 'configuration-invalid',
} as const);
export type RepositoryPolicyCoverageReason =
  (typeof RepositoryPolicyCoverageReason)[keyof typeof RepositoryPolicyCoverageReason];

/** Identifies a branch name that can be resolved as an exact GitHub branch ref. */
export class TrackedBranch {
  private constructor(readonly value: string) {}

  /** Accepts a plain Git branch name, without revision expressions. */
  public static decode(value: unknown): TrackedBranch | undefined {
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
