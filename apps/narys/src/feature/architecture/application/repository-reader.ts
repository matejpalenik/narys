/** A bounded text file selected for one revision-pinned source analysis. */
export interface RepositoryReadFile {
  readonly path: string;
  readonly content: string;
}

export interface RepositoryDescriptor {
  readonly id: string;
  readonly owner: string;
  readonly name: string;
  readonly url: string;
}

export interface ResolveRepositoryArea {
  readonly repositoryId: string;
  readonly path: string;
  readonly signal: AbortSignal;
}

export interface ReadRepositoryAt {
  readonly repositoryId: string;
  readonly path: string;
  readonly revision: string;
  readonly signal: AbortSignal;
}

/** Reads repository identity, current revision and bounded source at explicit commits. */
export interface RepositoryReader {
  resolveArea(input: ResolveRepositoryArea): Promise<{
    readonly repository: RepositoryDescriptor;
    readonly revision: string;
    readonly files: readonly RepositoryReadFile[];
  }>;
  readAt(input: ReadRepositoryAt): Promise<readonly RepositoryReadFile[]>;
}
