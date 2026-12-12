const commitPattern = /^[a-f0-9]{40}$/i;

/** A full, immutable Git commit identity. */
export class CommitSha {
  private constructor(readonly value: string) {}

  /** Decodes untrusted text into a normalized full SHA. */
  public static decode(input: unknown): CommitSha | undefined {
    return typeof input === 'string' && commitPattern.test(input)
      ? new CommitSha(input.toLowerCase())
      : undefined;
  }
}

/** The checked coordinates for a link to source at a specific GitHub revision. */
export interface GitHubSourceLocation {
  readonly repositoryUrl: string;
  readonly revision: string;
  readonly startLine: number;
  readonly endLine: number;
}

/** A repository-relative file or directory with no path traversal. */
export class RepositoryPath {
  private constructor(readonly value: string) {}

  /** Tests whether a source file is the selected file or belongs to the selected directory. */
  public contains(sourcePath: string): boolean {
    if (this.value.endsWith('/')) return sourcePath.startsWith(this.value);
    return sourcePath === this.value || sourcePath.startsWith(this.value + '/');
  }

  /** Encodes each file path segment without losing the revision or line anchors. */
  public linkToGitHub(input: GitHubSourceLocation): string {
    const encodedPath = this.value.split('/').map(encodeURIComponent).join('/');
    return `${input.repositoryUrl}/blob/${input.revision}/${encodedPath}#L${input.startLine}-L${input.endLine}`;
  }

  /** Decodes an external repository path and rejects traversal or control characters. */
  public static decode(input: unknown): RepositoryPath | undefined {
    if (
      typeof input !== 'string' ||
      input.length < 1 ||
      input.length > 240 ||
      input.startsWith('/') ||
      input.includes('\\') ||
      /[\u0000-\u001f]/.test(input) ||
      input.split('/').some((segment) => segment === '.' || segment === '..')
    )
      return undefined;
    return new RepositoryPath(input);
  }
}
