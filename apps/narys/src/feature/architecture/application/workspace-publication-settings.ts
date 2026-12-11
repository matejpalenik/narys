import type {
  AccessGrant,
  PublicationEligibility,
  WorkspacePublicationSetting,
} from '@narys/shared/architecture';

export type PublicationChange = {
  readonly published: boolean;
  readonly generation: number;
};

export interface WorkspacePublicationSettingsStore {
  load(workspaceId: string): Promise<WorkspacePublicationSetting | undefined>;
  set(grant: AccessGrant, change: PublicationChange): Promise<boolean>;
}

export type PublicationChangeOutcome =
  | { readonly kind: 'updated'; readonly published: boolean }
  | { readonly kind: 'denied' | 'conflict' | 'not-eligible' | 'verification-unavailable' };

export interface WorkspacePublicationCommands {
  current(grant: AccessGrant): Promise<PublicationChange | undefined>;
  change(
    grant: AccessGrant,
    change: PublicationChange,
    signal: AbortSignal,
  ): Promise<PublicationChangeOutcome>;
}

/** Checks publication eligibility before changing the setting under the granted generation. */
export class WorkspacePublicationSettings implements WorkspacePublicationCommands {
  readonly #store: WorkspacePublicationSettingsStore;
  readonly #eligibility: PublicationEligibility;
  readonly #scopedReadsEnabled: boolean;

  public constructor(
    store: WorkspacePublicationSettingsStore,
    eligibility: PublicationEligibility,
    options: { readonly scopedReadsEnabled: boolean },
  ) {
    this.#store = store;
    this.#eligibility = eligibility;
    this.#scopedReadsEnabled = options.scopedReadsEnabled;
  }

  public async current(grant: AccessGrant): Promise<PublicationChange | undefined> {
    if (grant.role !== 'maintainer') return undefined;
    const setting = await this.#store.load(grant.workspaceId);
    if (setting?.repositoryId !== grant.repositoryId) return undefined;
    return Object.freeze({ published: setting.published, generation: setting.generation });
  }

  public async change(
    grant: AccessGrant,
    change: PublicationChange,
    signal: AbortSignal,
  ): Promise<PublicationChangeOutcome> {
    if (grant.role !== 'maintainer') return { kind: 'denied' };
    if (change.published) {
      if (!this.#scopedReadsEnabled) return { kind: 'not-eligible' };
      const visibility = await this.#eligibility.refreshVisibility(grant.repositoryId, signal);
      if (visibility === 'unavailable') return { kind: 'verification-unavailable' };
      if (visibility === 'private') return { kind: 'not-eligible' };
    }
    signal.throwIfAborted();
    if (!(await this.#store.set(grant, change))) return { kind: 'conflict' };
    return { kind: 'updated', published: change.published };
  }
}
