export const WorkspacePermission = Object.freeze({ read: 'read', configure: 'configure' } as const);
export type WorkspacePermission = (typeof WorkspacePermission)[keyof typeof WorkspacePermission];
export const WorkspaceRole = Object.freeze({ viewer: 'viewer', maintainer: 'maintainer' } as const);
export type WorkspaceRole = (typeof WorkspaceRole)[keyof typeof WorkspaceRole];

export type AccessGrant = {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly bootstrapMaintainer: boolean;
  readonly role: WorkspaceRole;
  readonly sessionExpiresAt: number;
  readonly repositoryVerifiedAt: number;
};

export interface ActiveWorkspaceSession {
  readonly userId: string;
  readonly expiresAt: number;
}

export interface WorkspaceAccessStore {
  activeSession(sessionId: string): Promise<ActiveWorkspaceSession | undefined>;
  localRole(input: {
    readonly workspaceId: string;
    readonly userId: string;
  }): Promise<WorkspaceRole | undefined>;
  /** Allows bootstrap access only until the workspace has been configured. */
  workspaceExists(workspaceId: string): Promise<boolean>;
  githubAccountId(userId: string): Promise<string | undefined>;
  accessToken(userId: string): Promise<string | undefined>;
  lastVerifiedAt(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
  }): Promise<number | undefined>;
  rememberVerification(input: {
    readonly sessionId: string;
    readonly repositoryId: string;
    readonly verifiedAt: number;
  }): Promise<void>;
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

/** Checks maintainer access while the workspace has no selected repository. */
export interface WorkspaceRepositorySelectionAccess {
  canSelectRepository(workspaceId: string, sessionId: string): Promise<boolean>;
}

const repositoryVerificationMs = 60_000;

/** Enforces session, current local role and due GitHub access checks for every protected operation. */
export class WorkspaceAccess implements WorkspaceAccessPort, WorkspaceRepositorySelectionAccess {
  readonly #deps: {
    readonly store: WorkspaceAccessStore;
    readonly github: GitHubUserAccess;
    readonly bootstrapGitHubIds: ReadonlySet<string>;
    readonly now: () => number;
  };

  public constructor(deps: {
    readonly store: WorkspaceAccessStore;
    readonly github: GitHubUserAccess;
    readonly bootstrapGitHubIds: ReadonlySet<string>;
    readonly now: () => number;
  }) {
    this.#deps = deps;
  }

  /** Returns the earliest expiry of the current session and repository verification. */
  public static validUntil(grant: AccessGrant): number {
    return Math.min(grant.sessionExpiresAt, grant.repositoryVerifiedAt + repositoryVerificationMs);
  }

  /** Checks the current maintainer or bootstrap role before repository selection. */
  public async canSelectRepository(workspaceId: string, sessionId: string): Promise<boolean> {
    return (
      (
        await this.#localAccess(
          { workspaceId, permission: WorkspacePermission.configure },
          sessionId,
          this.#deps.now(),
        )
      ).kind === 'allow'
    );
  }

  /** Uses a successful repository check for at most sixty seconds and denies a failed due check. */
  public async authorize(input: AuthorizeWorkspaceOperation): Promise<AccessDecision> {
    const sessionId = input.sessionId;
    if (sessionId === null) return { kind: 'denied', reason: 'session' };
    const now = this.#deps.now();
    const before = await this.#localAccess(input, sessionId, now);
    if (before.kind === 'denied') return before;
    let current = before;
    if (input.repositoryId === undefined) return { kind: 'denied', reason: 'repo-access' };
    const lastVerifiedAt = await this.#deps.store.lastVerifiedAt({
      sessionId,
      repositoryId: input.repositoryId,
    });
    let repositoryVerifiedAt = lastVerifiedAt ?? 0;
    if (lastVerifiedAt === undefined || now - lastVerifiedAt >= repositoryVerificationMs) {
      const accessToken = await this.#deps.store.accessToken(before.session.userId);
      if (accessToken === undefined) return { kind: 'denied', reason: 'repo-access' };
      const result = await this.#deps.github.verify({
        userId: before.session.userId,
        accessToken,
        repositoryId: input.repositoryId,
        signal: input.signal,
      });
      if (result === 'unavailable') return { kind: 'denied', reason: 'verification-unavailable' };
      if (result === 'denied') return { kind: 'denied', reason: 'repo-access' };
      repositoryVerifiedAt = this.#deps.now();
      // The verification request may have outlived the local session or workspace grant.
      const after = await this.#localAccess(input, sessionId, repositoryVerifiedAt);
      if (after.kind === 'denied') return after;
      if (after.session.userId !== before.session.userId)
        return { kind: 'denied', reason: 'session' };
      current = after;
      await this.#deps.store.rememberVerification({
        sessionId,
        repositoryId: input.repositoryId,
        verifiedAt: repositoryVerifiedAt,
      });
    }
    return {
      kind: 'allow',
      grant: Object.freeze({
        workspaceId: input.workspaceId,
        repositoryId: input.repositoryId,
        sessionId,
        userId: current.session.userId,
        bootstrapMaintainer: current.bootstrapMaintainer,
        role: current.role,
        sessionExpiresAt: current.session.expiresAt,
        repositoryVerifiedAt,
      }),
    };
  }

  async #localAccess(
    input: Pick<AuthorizeWorkspaceOperation, 'workspaceId' | 'permission'>,
    sessionId: string,
    now: number,
  ): Promise<
    | {
        readonly kind: 'allow';
        readonly session: ActiveWorkspaceSession;
        readonly role: WorkspaceRole;
        readonly bootstrapMaintainer: boolean;
      }
    | Extract<AccessDecision, { kind: 'denied' }>
  > {
    const session = await this.#deps.store.activeSession(sessionId);
    if (session === undefined || session.expiresAt <= now)
      return { kind: 'denied', reason: 'session' };
    const role = await this.#deps.store.localRole({
      workspaceId: input.workspaceId,
      userId: session.userId,
    });
    const bootstrapMaintainer =
      role === undefined &&
      !(await this.#deps.store.workspaceExists(input.workspaceId)) &&
      this.#deps.bootstrapGitHubIds.has(
        (await this.#deps.store.githubAccountId(session.userId)) ?? '',
      );
    const effectiveRole = role ?? (bootstrapMaintainer ? WorkspaceRole.maintainer : undefined);
    if (
      effectiveRole === undefined ||
      (input.permission === WorkspacePermission.configure &&
        effectiveRole !== WorkspaceRole.maintainer)
    )
      return { kind: 'denied', reason: 'role' };
    return { kind: 'allow', session, role: effectiveRole, bootstrapMaintainer };
  }
}
