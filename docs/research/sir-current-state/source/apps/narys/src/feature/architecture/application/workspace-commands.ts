import { StartingMapModelInput } from './candidate-contract';
import { ArchitectureWorkspace } from '../domain/architecture-workspace';
import { RepositoryPath } from '../domain/identity';
import type { WorkspacePublicationWriter } from './workspace-ports';
import type { WorkspaceRepository } from './workspace-ports';
import type { AccessGrant, WorkspaceAccessPort } from './workspace-access';
import type { RepositoryBranchSource, RepositoryReader } from './repository-reader';
import { TrackedBranch } from '../domain/repository-analysis';

interface ConfigureWorkspaceContext {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly signal: AbortSignal;
}

/** Selects repository-wide onboarding or an existing area configuration. */
export type ConfigureWorkspace = ConfigureWorkspaceContext &
  ({ readonly branch: string; readonly selected?: true } | { readonly path: string });

export const ConfigureResultKind = Object.freeze({
  queued: 'queued',
  alreadyConfigured: 'already-configured',
  invalidPath: 'invalid-path',
  invalidBranch: 'invalid-branch',
  configurationConflict: 'configuration-conflict',
  temporarilyUnavailable: 'temporarily-unavailable',
  denied: 'denied',
} as const);

export type ConfigureResult =
  | { readonly kind: 'queued'; readonly revision?: string }
  | { readonly kind: 'already-configured'; readonly revision?: string }
  | { readonly kind: 'invalid-path' }
  | { readonly kind: 'invalid-branch' }
  | { readonly kind: 'configuration-conflict' }
  | { readonly kind: 'temporarily-unavailable' }
  | { readonly kind: 'denied' };

/** Coordinates protected setup and pins the initial source before queuing background analysis. */
export class WorkspaceCommands {
  constructor(
    private readonly deps: {
      readonly access: WorkspaceAccessPort;
      readonly workspaces: WorkspaceRepository;
      readonly publicationWriter: WorkspacePublicationWriter;
      readonly repository: RepositoryReader;
      readonly branchSource?: RepositoryBranchSource;
      readonly configuredBranch?: string | undefined;
      readonly verifySelection?: (repositoryId: string, signal: AbortSignal) => Promise<boolean>;
    },
  ) {}

  /** Authorizes a maintainer, resolves the selected area at one revision, and commits setup with its first job. */
  async configure(input: ConfigureWorkspace): Promise<ConfigureResult> {
    const permission = await this.deps.access.authorize({
      sessionId: input.sessionId,
      workspaceId: input.workspaceId,
      repositoryId: input.repositoryId,
      permission: 'configure',
      signal: input.signal,
    });
    if (permission.kind !== 'allow' || permission.grant.role !== 'maintainer') {
      return { kind: 'denied' };
    }
    if ('branch' in input) return this.configureBranch(input, permission.grant);
    const path = RepositoryPath.decode(input.path);
    if (path === undefined) return { kind: 'invalid-path' };

    const existing = this.deps.workspaces.load(input.workspaceId);
    if (existing !== undefined) {
      return existing.aggregate.state.path === path.value &&
        existing.aggregate.state.repositoryId === input.repositoryId
        ? { kind: 'already-configured' }
        : { kind: 'invalid-path' };
    }

    try {
      const area = await this.deps.repository.resolveArea({
        repositoryId: input.repositoryId,
        path: path.value,
        signal: input.signal,
      });
      if (
        StartingMapModelInput.encode({
          path: path.value,
          revision: area.revision,
          files: area.files,
        }) === undefined
      )
        return { kind: 'invalid-path' };

      const aggregate = ArchitectureWorkspace.configure({
        id: input.workspaceId,
        repositoryId: area.repository.id,
        repositoryOwner: area.repository.owner,
        repositoryName: area.repository.name,
        repositoryUrl: area.repository.url,
        path: path.value,
        initialRevision: area.revision,
        configuredBy: permission.grant.userId,
      });
      if (aggregate === undefined || area.files.length === 0) return { kind: 'invalid-path' };
      const saved = this.deps.publicationWriter.saveConfiguration({
        aggregate,
        expectedVersion: 0,
        actor: permission.grant,
      });
      if (saved === 'saved') return { kind: 'queued' };
      if (saved === 'denied') return { kind: 'denied' };
      return this.deps.workspaces.load(input.workspaceId) === undefined
        ? { kind: 'temporarily-unavailable' }
        : { kind: 'already-configured' };
    } catch {
      return { kind: 'temporarily-unavailable' };
    }
  }

  private async configureBranch(
    input: ConfigureWorkspaceContext & { readonly branch: string; readonly selected?: true },
    actor: AccessGrant,
  ): Promise<ConfigureResult> {
    const branch = TrackedBranch.decode(input.branch);
    if (branch === undefined) return { kind: 'invalid-branch' };
    if (
      input.selected !== true &&
      this.deps.configuredBranch !== undefined &&
      this.deps.configuredBranch !== branch.value
    )
      return { kind: 'configuration-conflict' };

    try {
      if (
        input.selected === true &&
        !(await this.deps.verifySelection?.(input.repositoryId, input.signal))
      )
        return { kind: 'denied' };
      if (input.signal.aborted) return { kind: 'temporarily-unavailable' };
      const prior = this.deps.workspaces.load(input.workspaceId);
      if (prior !== undefined) return this.configuredBranch(prior.aggregate, actor, branch.value);
      const pin = await this.deps.branchSource?.resolveBranch({
        repositoryId: input.repositoryId,
        branch: branch.value,
        signal: input.signal,
      });
      if (pin === undefined || input.signal.aborted) return { kind: 'temporarily-unavailable' };
      if (pin.repository.id !== input.repositoryId) return { kind: 'denied' };
      const aggregate = ArchitectureWorkspace.configure({
        id: input.workspaceId,
        repositoryId: pin.repository.id,
        repositoryOwner: pin.repository.owner,
        repositoryName: pin.repository.name,
        repositoryUrl: pin.repository.url,
        trackedBranch: branch.value,
        path: '.',
        initialRevision: pin.revision,
        configuredBy: actor.userId,
      });
      if (aggregate === undefined) return { kind: 'temporarily-unavailable' };
      const saved = this.deps.publicationWriter.saveConfiguration({
        aggregate,
        expectedVersion: 0,
        actor,
      });
      if (saved === 'saved') return { kind: 'queued', revision: aggregate.state.initialRevision };
      if (saved === 'denied') return { kind: 'denied' };
      const winner = this.deps.workspaces.load(input.workspaceId);
      return winner === undefined
        ? { kind: 'temporarily-unavailable' }
        : this.configuredBranch(winner.aggregate, actor, branch.value);
    } catch {
      return { kind: 'temporarily-unavailable' };
    }
  }

  private configuredBranch(
    workspace: ArchitectureWorkspace,
    actor: AccessGrant,
    branch: string,
  ): ConfigureResult {
    if (workspace.state.repositoryId !== actor.repositoryId) return { kind: 'denied' };
    return workspace.state.trackedBranch === branch
      ? { kind: 'already-configured', revision: workspace.state.initialRevision }
      : { kind: 'configuration-conflict' };
  }
}
