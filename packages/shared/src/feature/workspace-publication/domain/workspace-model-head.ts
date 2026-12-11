import type { SnapshotId } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';

/** Pinned workspace revision and the publication generation that requested it. */
export interface PublicationTarget {
  readonly workspaceId: string;
  readonly origin: SourceOrigin;
  readonly generation: number;
}

/** The last activated immutable snapshot and its original publication generation. */
export interface ModelActivation {
  readonly snapshotId: SnapshotId;
  readonly generation: number;
}

/** Whether the comparison for a verified tracked-branch interval can support map advancement. */
export interface BranchIntervalCoverage {
  readonly before: string;
  readonly after: string;
  readonly checked: boolean;
}

/** This extraction can no longer replace the workspace's active snapshot. */
export class StaleSnapshotPublication extends Error {
  constructor(readonly workspaceId: string) {
    super('Snapshot publication does not match the desired workspace revision and generation');
    this.name = 'StaleSnapshotPublication';
  }
}

/** Preserves the last visible model while a different immutable revision is being analysed. */
export class WorkspaceModelHead {
  #desired: PublicationTarget | undefined;
  #active: ModelActivation | undefined;

  private constructor(private readonly workspaceId: string) {}

  /** Opens a workspace model head before its first analysis has been requested. */
  static open(workspaceId: string): WorkspaceModelHead {
    if (!workspaceId) throw new TypeError('Workspace identity is required');
    return new WorkspaceModelHead(workspaceId);
  }

  /** Requires an unambiguous chain of covered intervals from the displayed revision. */
  static hasContinuousCoverage(
    displayed: string,
    target: string,
    intervals: readonly BranchIntervalCoverage[],
  ): boolean {
    const outgoing = new Map<string, BranchIntervalCoverage[]>();
    for (const interval of intervals) {
      const candidates = outgoing.get(interval.before) ?? [];
      candidates.push(interval);
      outgoing.set(interval.before, candidates);
    }
    const visited = new Set<string>();
    let revision = displayed;
    while (revision !== target) {
      if (visited.has(revision)) return false;
      visited.add(revision);
      const candidates = outgoing.get(revision);
      const next = candidates?.length === 1 ? candidates[0] : undefined;
      if (next?.checked !== true) return false;
      revision = next.after;
    }
    return true;
  }

  /** Reconstructs head state within the same transaction that will check and advance it. */
  static restore(target: PublicationTarget, active?: ModelActivation): WorkspaceModelHead {
    if (
      !this.validGeneration(target.generation) ||
      (active !== undefined &&
        (!this.validGeneration(active.generation) || active.generation > target.generation))
    ) {
      throw new StaleSnapshotPublication(target.workspaceId);
    }
    const head = this.open(target.workspaceId);
    head.#desired = head.freezeTarget(target.origin, target.generation);
    if (active !== undefined) head.#active = Object.freeze({ ...active });
    return head;
  }

  /** Records a fresh publication target without changing the last activated snapshot. */
  request(origin: SourceOrigin): PublicationTarget {
    const generation = (this.#desired?.generation ?? 0) + 1;
    if (!WorkspaceModelHead.validGeneration(generation))
      throw new StaleSnapshotPublication(this.workspaceId);
    this.#desired = this.freezeTarget(origin, generation);
    return this.#desired;
  }

  /** Advances only the matching target, allowing idempotent retries of the same snapshot. */
  advance(
    target: PublicationTarget,
    snapshotId: SnapshotId,
    origin: SourceOrigin,
  ): ModelActivation {
    if (
      target.workspaceId !== this.workspaceId ||
      target.generation !== this.#desired?.generation ||
      !this.sameOrigin(target.origin, this.#desired.origin) ||
      !this.sameOrigin(target.origin, origin)
    ) {
      throw new StaleSnapshotPublication(this.workspaceId);
    }
    if (this.#active?.generation === target.generation && this.#active.snapshotId !== snapshotId) {
      throw new StaleSnapshotPublication(this.workspaceId);
    }
    this.#active = Object.freeze({ snapshotId, generation: target.generation });
    return this.#active;
  }

  /** Identifies the snapshot readers can pin while the desired revision is pending. */
  snapshot(): SnapshotId | undefined {
    return this.#active?.snapshotId;
  }

  private freezeTarget(origin: SourceOrigin, generation: number): PublicationTarget {
    if (!origin.repository || !origin.revision)
      throw new StaleSnapshotPublication(this.workspaceId);
    return Object.freeze({
      workspaceId: this.workspaceId,
      origin: Object.freeze({ ...origin }),
      generation,
    });
  }

  private sameOrigin(left: SourceOrigin, right: SourceOrigin): boolean {
    return CanonicalIdentity.revisionKey(left).key === CanonicalIdentity.revisionKey(right).key;
  }

  private static validGeneration(generation: number): boolean {
    return Number.isSafeInteger(generation) && generation > 0;
  }
}
