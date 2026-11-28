import { StartingMapModelInput } from './candidate-contract';
import { ArchitectureWorkspace } from '../domain/architecture-workspace';
import { RepositoryPath } from '../domain/identity';
import type { WorkspacePublicationWriter } from './workspace-ports';
import type { WorkspaceRepository } from './workspace-ports';
import type { WorkspaceAccessPort } from './workspace-access';
import type { RepositoryReader } from './repository-reader';

export interface ConfigureWorkspace {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly path: string;
  readonly signal: AbortSignal;
}

export const ConfigureResultKind = Object.freeze({
  queued: 'queued',
  alreadyConfigured: 'already-configured',
  invalidPath: 'invalid-path',
  temporarilyUnavailable: 'temporarily-unavailable',
  denied: 'denied',
} as const);

export type ConfigureResult =
  | { readonly kind: 'queued' }
  | { readonly kind: 'already-configured' }
  | { readonly kind: 'invalid-path' }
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
}
