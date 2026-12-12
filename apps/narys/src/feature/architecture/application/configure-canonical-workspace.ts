import {
  WorkspaceConfiguration,
  type ConfigureWorkspaceState,
} from '../domain/workspace-configuration';
import {
  type AccessGrant,
  type RepositoryBranchSource,
  TrackedBranch,
  type WorkspaceAccessPort,
} from '@narys/shared/architecture';

export interface WorkspaceConfigurationStore {
  load(workspaceId: string): Promise<ConfigureWorkspaceState | undefined>;
  save(
    state: ConfigureWorkspaceState,
    actor: AccessGrant,
  ): Promise<'saved' | 'conflict' | 'denied'>;
}

interface ConfigureWorkspaceContext {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly signal: AbortSignal;
}

/** Selects repository-wide onboarding or an existing area configuration. */
export type ConfigureWorkspace = ConfigureWorkspaceContext &
  ({ readonly branch: string; readonly selected?: true } | { readonly path: string });

export type ConfigureResult =
  | { readonly kind: 'queued'; readonly revision?: string }
  | { readonly kind: 'already-configured'; readonly revision?: string }
  | { readonly kind: 'invalid-path' }
  | { readonly kind: 'invalid-branch' }
  | { readonly kind: 'configuration-conflict' }
  | { readonly kind: 'temporarily-unavailable' }
  | { readonly kind: 'denied' };

/** Configures the authorized workspace and returns the observable setup outcome. */
export interface WorkspaceSetupCommands {
  configure(input: ConfigureWorkspace): Promise<ConfigureResult>;
}

/** Coordinates protected setup and pins the initial source before queuing background analysis. */
export class ConfigureCanonicalWorkspace implements WorkspaceSetupCommands {
  readonly #deps: {
    readonly access: WorkspaceAccessPort;
    readonly workspaces: WorkspaceConfigurationStore;
    readonly branchSource: RepositoryBranchSource;
    readonly configuredBranch?: string | undefined;
    readonly defaultRepositoryBranch: (
      repositoryId: string,
      signal: AbortSignal,
    ) => Promise<string>;
    readonly verifySelection?: (repositoryId: string, signal: AbortSignal) => Promise<boolean>;
  };

  public constructor(deps: {
    readonly access: WorkspaceAccessPort;
    readonly workspaces: WorkspaceConfigurationStore;
    readonly branchSource: RepositoryBranchSource;
    readonly configuredBranch?: string | undefined;
    readonly defaultRepositoryBranch: (
      repositoryId: string,
      signal: AbortSignal,
    ) => Promise<string>;
    readonly verifySelection?: (repositoryId: string, signal: AbortSignal) => Promise<boolean>;
  }) {
    this.#deps = deps;
  }

  /** Authorizes a maintainer, resolves the selected area at one revision, and commits setup with its first job. */
  public async configure(input: ConfigureWorkspace): Promise<ConfigureResult> {
    const permission = await this.#deps.access.authorize({
      sessionId: input.sessionId,
      workspaceId: input.workspaceId,
      repositoryId: input.repositoryId,
      permission: 'configure',
      signal: input.signal,
    });
    if (permission.kind !== 'allow' || permission.grant.role !== 'maintainer') {
      return { kind: 'denied' };
    }
    if ('branch' in input) return this.#configureBranch(input, permission.grant);
    if (input.path !== '.') return { kind: 'invalid-path' };
    const prior = await this.#deps.workspaces.load(input.workspaceId);
    if (prior !== undefined && prior.trackedBranch !== undefined)
      return this.#configuredBranch(prior, permission.grant, prior.trackedBranch);
    try {
      const branch = await this.#deps.defaultRepositoryBranch(input.repositoryId, input.signal);
      return this.#configureBranch({ ...input, branch }, permission.grant);
    } catch {
      return { kind: 'temporarily-unavailable' };
    }
  }

  async #configureBranch(
    input: ConfigureWorkspaceContext & { readonly branch: string; readonly selected?: true },
    actor: AccessGrant,
  ): Promise<ConfigureResult> {
    const branch = TrackedBranch.decode(input.branch);
    if (branch === undefined) return { kind: 'invalid-branch' };
    if (
      input.selected !== true &&
      this.#deps.configuredBranch !== undefined &&
      this.#deps.configuredBranch !== branch.value
    )
      return { kind: 'configuration-conflict' };

    try {
      if (
        input.selected === true &&
        !(await this.#deps.verifySelection?.(input.repositoryId, input.signal))
      )
        return { kind: 'denied' };
      if (input.signal.aborted) return { kind: 'temporarily-unavailable' };
      const prior = await this.#deps.workspaces.load(input.workspaceId);
      if (prior !== undefined) return this.#configuredBranch(prior, actor, branch.value);
      const pin = await this.#deps.branchSource.resolveBranch({
        repositoryId: input.repositoryId,
        branch: branch.value,
        signal: input.signal,
      });
      if (pin === undefined || input.signal.aborted) return { kind: 'temporarily-unavailable' };
      if (pin.repository.id !== input.repositoryId) return { kind: 'denied' };
      const aggregate = WorkspaceConfiguration.decode({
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
      const saved = await this.#deps.workspaces.save(aggregate, actor);
      if (saved === 'saved') return { kind: 'queued', revision: aggregate.initialRevision };
      if (saved === 'denied') return { kind: 'denied' };
      const winner = await this.#deps.workspaces.load(input.workspaceId);
      return winner === undefined
        ? { kind: 'temporarily-unavailable' }
        : this.#configuredBranch(winner, actor, branch.value);
    } catch {
      return { kind: 'temporarily-unavailable' };
    }
  }

  #configuredBranch(
    workspace: ConfigureWorkspaceState,
    actor: AccessGrant,
    branch: string,
  ): ConfigureResult {
    if (workspace.repositoryId !== actor.repositoryId) return { kind: 'denied' };
    return workspace.trackedBranch === branch
      ? { kind: 'already-configured', revision: workspace.initialRevision }
      : { kind: 'configuration-conflict' };
  }
}
