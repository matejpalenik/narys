import type { WorkspaceAccessPort } from './workspace-access';
import type { WorkspaceRepository, WorkspaceReadPort } from './workspace-ports';
import type { ObservationView, WorkspaceMapView, WorkspaceQuery } from '../view-contract';

export interface ReadWorkspaceQuery {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly repositoryId?: string;
  readonly signal?: AbortSignal;
  readonly query: WorkspaceQuery;
}

export type WorkspaceQueryResult =
  | {
      readonly kind: 'workspace';
      readonly map: WorkspaceMapView;
      readonly observation?: ObservationView;
    }
  | { readonly kind: 'denied' };

/** Authorizes each request before resolving a map summary or revision-bound observation. */
export class WorkspaceQueries {
  constructor(
    private readonly deps: {
      readonly access: WorkspaceAccessPort;
      readonly workspaces: WorkspaceRepository;
      readonly readPort: WorkspaceReadPort;
    },
  ) {}

  /** Resolves the workspace's repository identity before authorizing its protected read. */
  async read(input: ReadWorkspaceQuery): Promise<WorkspaceQueryResult> {
    const loaded = this.deps.workspaces.load(input.workspaceId);
    const repositoryId = loaded?.aggregate.state.repositoryId ?? input.repositoryId;
    const access = await this.deps.access.authorize({
      sessionId: input.sessionId,
      workspaceId: input.workspaceId,
      ...(repositoryId === undefined ? {} : { repositoryId }),
      permission: 'read',
      signal: input.signal ?? new AbortController().signal,
    });
    if (access.kind !== 'allow') return { kind: 'denied' };
    const result = this.deps.readPort.read({ workspaceId: input.workspaceId, query: input.query });
    return { kind: 'workspace', ...result };
  }
}
