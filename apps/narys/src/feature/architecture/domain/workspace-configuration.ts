import { CommitSha, RepositoryPath } from '@narys/shared/architecture/domain/identity';
import { TrackedBranch } from '@narys/shared/architecture/domain/repository-analysis';

export type ConfigureWorkspaceState = {
  readonly id: string;
  readonly repositoryId: string;
  readonly repositoryOwner: string;
  readonly repositoryName: string;
  readonly repositoryUrl: string;
  readonly path: string;
  readonly trackedBranch?: string;
  readonly initialRevision: string;
  readonly configuredBy: string;
};

/** Validates the configured repository identity, path, branch and immutable Git revision. */
export class WorkspaceConfiguration {
  public static decode(input: ConfigureWorkspaceState): ConfigureWorkspaceState | undefined {
    const path =
      input.trackedBranch === undefined
        ? RepositoryPath.decode(input.path)?.value
        : input.path === '.' && TrackedBranch.decode(input.trackedBranch) !== undefined
          ? input.path
          : undefined;
    const revision = CommitSha.decode(input.initialRevision);
    const validRepository =
      input.id.trim().length > 0 &&
      input.repositoryId.trim().length > 0 &&
      /^[a-z0-9-]+$/i.test(input.repositoryOwner) &&
      /^[a-z0-9_.-]+$/i.test(input.repositoryName) &&
      input.repositoryUrl ===
        `https://github.com/${input.repositoryOwner}/${input.repositoryName}` &&
      input.configuredBy.trim().length > 0;
    if (!validRepository || path === undefined || revision === undefined) return undefined;
    return { ...input, path, initialRevision: revision.value };
  }
}
