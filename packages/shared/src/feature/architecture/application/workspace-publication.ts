import type { AccessGrant } from './workspace-access';

export type RepositoryVisibility = 'public' | 'private' | 'unavailable';

/** Refreshes the repository visibility used to authorize workspace publication. */
export interface PublicationEligibility {
  refreshVisibility(repositoryId: string, signal: AbortSignal): Promise<RepositoryVisibility>;
}

export type WorkspacePublicationSetting = {
  readonly repositoryId: string;
  readonly published: boolean;
  readonly generation: number;
};

export type PublicationDecision =
  | { readonly kind: 'private' | 'unavailable' }
  | { readonly kind: 'public'; readonly generation: number; readonly validUntil: number };

/** Identifies the publication generation independently of signed-in workspace sessions. */
export type GuestWorkspaceGrant = AccessGrant & {
  readonly publicationGeneration: number;
};

const publicVerificationMs = 60_000;
type VisibilityProof =
  | { readonly kind: 'private' | 'unavailable' }
  | { readonly kind: 'public'; readonly validUntil: number };

/** Enforces opt-in publication and current repository eligibility for each guest read. */
export class WorkspacePublication implements PublicationEligibility {
  readonly #verified: Map<string, { readonly kind: 'public'; readonly validUntil: number }> =
    new Map<string, Extract<VisibilityProof, { kind: 'public' }>>();
  readonly #pending: Map<string, Promise<VisibilityProof>> = new Map<
    string,
    Promise<VisibilityProof>
  >();
  readonly #dependencies: {
    readonly load: (workspaceId: string) => Promise<WorkspacePublicationSetting | undefined>;
    readonly verify: (repositoryId: string, signal: AbortSignal) => Promise<RepositoryVisibility>;
    readonly now: () => number;
  };

  public constructor(dependencies: {
    readonly load: (workspaceId: string) => Promise<WorkspacePublicationSetting | undefined>;
    readonly verify: (repositoryId: string, signal: AbortSignal) => Promise<RepositoryVisibility>;
    readonly now: () => number;
  }) {
    this.#dependencies = dependencies;
  }

  public async authorize(
    workspaceId: string,
    repositoryId: string,
    signal: AbortSignal,
    expectedGeneration?: number,
    requiredOrigin = repositoryId,
  ): Promise<PublicationDecision> {
    const { load, now } = this.#dependencies;
    const setting = await load(workspaceId);
    if (
      setting?.published !== true ||
      setting.repositoryId !== repositoryId ||
      (expectedGeneration !== undefined && setting.generation !== expectedGeneration)
    )
      return { kind: 'private' };
    let proof = this.#verified.get(requiredOrigin);
    if (proof === undefined || proof.validUntil <= now()) {
      const verified = await this.#verify(requiredOrigin, signal);
      if (verified.kind !== 'public') return verified;
      proof = verified;
      const current = await load(workspaceId);
      if (
        current?.published !== true ||
        current.repositoryId !== repositoryId ||
        current.generation !== setting.generation
      )
        return { kind: 'private' };
    }
    return signal.aborted ||
      this.#verified.get(requiredOrigin) !== proof ||
      proof.validUntil <= now()
      ? { kind: 'unavailable' }
      : {
          kind: 'public',
          generation: setting.generation,
          validUntil: proof.validUntil,
        };
  }

  /** Refreshes shared repository visibility before an operator enables publication. */
  public async refreshVisibility(
    repositoryId: string,
    signal: AbortSignal,
  ): Promise<RepositoryVisibility> {
    return (await this.#verify(repositoryId, signal)).kind;
  }

  async #verify(repositoryId: string, signal: AbortSignal): Promise<VisibilityProof> {
    const pending = this.#pending.get(repositoryId);
    if (pending !== undefined) return pending;
    const verification = this.#check(repositoryId, signal);
    this.#pending.set(repositoryId, verification);
    try {
      return await verification;
    } finally {
      this.#pending.delete(repositoryId);
    }
  }

  async #check(repositoryId: string, signal: AbortSignal): Promise<VisibilityProof> {
    const { verify, now } = this.#dependencies;
    const visibility = await verify(repositoryId, signal);
    if (visibility !== 'public') {
      this.#verified.delete(repositoryId);
      return { kind: visibility };
    }
    const proof = { kind: 'public', validUntil: now() + publicVerificationMs } as const;
    this.#verified.delete(repositoryId);
    const oldest = this.#verified.keys().next().value;
    if (this.#verified.size >= 64 && oldest !== undefined) this.#verified.delete(oldest);
    this.#verified.set(repositoryId, proof);
    return proof;
  }

  /** Constructs a read-only guest grant whose handle namespace changes on withdrawal. */
  public static grant(
    workspaceId: string,
    repositoryId: string,
    decision: Extract<PublicationDecision, { kind: 'public' }>,
  ): GuestWorkspaceGrant {
    return Object.freeze({
      workspaceId,
      repositoryId,
      role: 'viewer',
      bootstrapMaintainer: false,
      sessionId: 'published/' + decision.generation,
      userId: 'published',
      publicationGeneration: decision.generation,
      sessionExpiresAt: decision.validUntil,
      repositoryVerifiedAt: decision.validUntil - publicVerificationMs,
    });
  }
}
