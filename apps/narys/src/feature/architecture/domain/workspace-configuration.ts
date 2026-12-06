import { CommitSha, RepositoryPath } from '@narys/workspace/architecture/domain/identity';
import { TrackedBranch } from '@narys/workspace/architecture/domain/repository-analysis';

export interface ConfigureWorkspaceState {
  readonly id: string;
  readonly repositoryId: string;
  readonly repositoryOwner: string;
  readonly repositoryName: string;
  readonly repositoryUrl: string;
  readonly path: string;
  readonly trackedBranch?: string;
  readonly initialRevision: string;
  readonly configuredBy: string;
}

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

/** Validates the configured repository identity, path, branch and immutable Git revision. */
export class WorkspaceConfiguration {
  static decode(input: ConfigureWorkspaceState): ConfigureWorkspaceState | undefined {
    const path =
      input.trackedBranch === undefined
        ? RepositoryPath.decode(input.path)?.value
        : input.path === '.' && TrackedBranch.decode(input.trackedBranch) !== undefined
          ? input.path
          : undefined;
    const revision = CommitSha.decode(input.initialRevision);
    const validRepository =
      isNonEmpty(input.id) &&
      isNonEmpty(input.repositoryId) &&
      /^[a-z0-9-]+$/i.test(input.repositoryOwner) &&
      /^[a-z0-9_.-]+$/i.test(input.repositoryName) &&
      input.repositoryUrl ===
        `https://github.com/${input.repositoryOwner}/${input.repositoryName}` &&
      isNonEmpty(input.configuredBy);
    if (!validRepository || path === undefined || revision === undefined) return undefined;
    return { ...input, path, initialRevision: revision.value };
  }
}
