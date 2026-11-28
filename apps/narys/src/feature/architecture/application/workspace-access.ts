export const WorkspacePermission = Object.freeze({ read: 'read', configure: 'configure' } as const);
export type WorkspacePermission = (typeof WorkspacePermission)[keyof typeof WorkspacePermission];
export const WorkspaceRole = Object.freeze({ viewer: 'viewer', maintainer: 'maintainer' } as const);
export type WorkspaceRole = (typeof WorkspaceRole)[keyof typeof WorkspaceRole];

export interface AccessGrant {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly bootstrapMaintainer: boolean;
  readonly role: WorkspaceRole;
  readonly sessionExpiresAt: number;
  readonly repositoryVerifiedAt: number;
}

export interface ActiveWorkspaceSession {
  readonly userId: string;
  readonly expiresAt: number;
}

export interface WorkspaceAccessStore {
  activeSession(sessionId: string): ActiveWorkspaceSession | undefined;
  localRole(input: {
    readonly workspaceId: string;
    readonly userId: string;
  }): WorkspaceRole | undefined;
  /** Allows bootstrap access only until the workspace has been configured. */
  workspaceExists(workspaceId: string): boolean;
  githubAccountId(userId: string): string | undefined;
  accessToken(userId: string): string | undefined | Promise<string | undefined>;
  lastVerifiedAt(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
  }): number | undefined;
  rememberVerification(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
    readonly verifiedAt: number;
  }): void;
}

export type RepositoryAccessResult = 'allowed' | 'denied' | 'unavailable';

export interface GitHubUserAccess {
  verify(input: {
    readonly userId: string;
    readonly accessToken: string;
    readonly repositoryId: string;
    readonly signal: AbortSignal;
  }): Promise<RepositoryAccessResult>;
}

export type AccessDecision =
  | { readonly kind: 'allow'; readonly grant: AccessGrant }
  | {
      readonly kind: 'denied';
      readonly reason: 'session' | 'role' | 'repo-access' | 'verification-unavailable';
    };

export interface AuthorizeWorkspaceOperation {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly repositoryId?: string;
  readonly permission: WorkspacePermission;
  readonly signal: AbortSignal;
}

export interface WorkspaceAccessPort {
  authorize(input: AuthorizeWorkspaceOperation): Promise<AccessDecision>;
}

/** Enforces session, current local role and due GitHub access checks for every protected operation. */
export class WorkspaceAccess implements WorkspaceAccessPort {
  constructor(
    private readonly deps: {
      readonly store: WorkspaceAccessStore;
      readonly github: GitHubUserAccess;
      readonly bootstrapGitHubIds: ReadonlySet<string>;
      readonly now: () => number;
    },
  ) {}

  /** Uses a successful repository check for at most sixty seconds and denies a failed due check. */
  async authorize(input: AuthorizeWorkspaceOperation): Promise<AccessDecision> {
    if (input.sessionId === null) return { kind: 'denied', reason: 'session' };
    const session = this.deps.store.activeSession(input.sessionId);
    const now = this.deps.now();
    if (session === undefined || session.expiresAt <= now)
      return { kind: 'denied', reason: 'session' };
    const role = this.deps.store.localRole({
      workspaceId: input.workspaceId,
      userId: session.userId,
    });
    const bootstrapMaintainer =
      role === undefined &&
      !this.deps.store.workspaceExists(input.workspaceId) &&
      this.deps.bootstrapGitHubIds.has(this.deps.store.githubAccountId(session.userId) ?? '');
    const effectiveRole = role ?? (bootstrapMaintainer ? WorkspaceRole.maintainer : undefined);
    if (
      effectiveRole === undefined ||
      (input.permission === WorkspacePermission.configure &&
        effectiveRole !== WorkspaceRole.maintainer)
    ) {
      return { kind: 'denied', reason: 'role' };
    }
    if (input.repositoryId === undefined) return { kind: 'denied', reason: 'repo-access' };
    const lastVerifiedAt = this.deps.store.lastVerifiedAt({
      sessionId: input.sessionId,
      repositoryId: input.repositoryId,
    });
    let repositoryVerifiedAt = lastVerifiedAt ?? 0;
    if (lastVerifiedAt === undefined || now - lastVerifiedAt >= 60_000) {
      const accessToken = await this.deps.store.accessToken(session.userId);
      if (accessToken === undefined) return { kind: 'denied', reason: 'repo-access' };
      const result = await this.deps.github.verify({
        userId: session.userId,
        accessToken,
        repositoryId: input.repositoryId,
        signal: input.signal,
      });
      if (result === 'unavailable') return { kind: 'denied', reason: 'verification-unavailable' };
      if (result === 'denied') return { kind: 'denied', reason: 'repo-access' };
      repositoryVerifiedAt = now;
      this.deps.store.rememberVerification({
        sessionId: input.sessionId,
        repositoryId: input.repositoryId,
        verifiedAt: now,
      });
    }
    return {
      kind: 'allow',
      grant: {
        workspaceId: input.workspaceId,
        repositoryId: input.repositoryId,
        sessionId: input.sessionId,
        userId: session.userId,
        bootstrapMaintainer,
        role: effectiveRole,
        sessionExpiresAt: session.expiresAt,
        repositoryVerifiedAt,
      },
    };
  }
}
