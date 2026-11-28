import type { WorkspaceAccessPort } from './workspace-access';
import type { WorkspaceReadPort } from './workspace-ports';
import type { ObservationView, WorkspaceMapView, WorkspaceQuery } from '../view-contract';

/** Selects the workspace and view to resolve for the current request session. */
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
      readonly readPort: WorkspaceReadPort;
    },
  ) {}

  /** Resolves the workspace's repository identity before authorizing its protected read. */
  async read(input: ReadWorkspaceQuery): Promise<WorkspaceQueryResult> {
    const repositoryId =
      this.deps.readPort.repositoryForAccess(input.workspaceId) ?? input.repositoryId;
    const access = await this.deps.access.authorize({
      sessionId: input.sessionId,
      workspaceId: input.workspaceId,
      ...(repositoryId === undefined ? {} : { repositoryId }),
      permission: 'read',
      signal: input.signal ?? new AbortController().signal,
    });
    if (access.kind !== 'allow') return { kind: 'denied' };
    const result = this.deps.readPort.read({ access: access.grant, query: input.query });
    return result === undefined ? { kind: 'denied' } : { kind: 'workspace', ...result };
  }
}
