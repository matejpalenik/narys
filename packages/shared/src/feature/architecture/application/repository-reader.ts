import type { RepositoryChoice } from '../repository-selection-contract';

/** A bounded text file selected for one revision-pinned source analysis. */
export interface RepositoryReadFile {
  readonly path: string;
  readonly content: string;
}

/** Identifies the source code repository verified by the provider. */
export interface SourceCodeRepositoryDescriptor {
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
    readonly repository: SourceCodeRepositoryDescriptor;
    readonly revision: string;
    readonly files: readonly RepositoryReadFile[];
  }>;
  readAt(input: ReadRepositoryAt): Promise<readonly RepositoryReadFile[]>;
}

/** Resolves the tip of an exact branch under the caller's repository grant. */
export interface RepositoryBranchSource {
  resolveBranch(input: {
    readonly repositoryId: string;
    readonly branch: string;
    readonly signal: AbortSignal;
  }): Promise<{ readonly repository: SourceCodeRepositoryDescriptor; readonly revision: string }>;
}

/** Reads choices visible to the requesting user through a workspace's installation. */
export interface RepositoryChoiceSource {
  listRepositoryChoices(
    installationId: string,
    signal: AbortSignal,
  ): Promise<readonly RepositoryChoice[]>;
  listBranchChoices(repositoryId: string, signal: AbortSignal): Promise<readonly string[]>;
}
