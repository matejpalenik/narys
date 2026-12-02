import {
  AnalysisPhase,
  type ProjectIndexCoverage,
  type TrackedRepositoryEntry,
} from '../domain/repository-analysis';
import {
  WorkerRunKind,
  type RunDueAnalysis,
  type WorkerRunResult,
  analysisAttemptTimeoutMs,
} from './analysis-worker';
import type { SourceCodeRepositoryDescriptor } from './repository-reader';

/** Identifies exact bytes in the worker-owned artifact store. */
export type ArtifactDigest = string & { readonly artifactDigest: unique symbol };

/** Identifies a branch's accepted source independently of its moving head. */
export interface PinnedSourceCodeRepository {
  readonly sourceCodeRepository: SourceCodeRepositoryDescriptor;
  readonly branch: string;
  readonly commit: string;
}

/** Identifies a durable analysis run at one workspace revision. */
export interface AnalysisRunReference {
  readonly workspaceId: string;
  readonly runId: string;
  readonly source: PinnedSourceCodeRepository;
}

/** Describes the immutable inventory and any available index at that commit. */
export interface IndexedRevision {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly index: ArtifactDigest | null;
  readonly registry: ArtifactDigest;
  readonly projectScopeIds: readonly string[];
}

/** Records the coverage and verified index manifest for a single indexing run. */
export interface RepositoryIndexResult {
  readonly index: ArtifactDigest | null;
  readonly coverage: readonly ProjectIndexCoverage[];
}

/** Fences writes to an active repository analysis attempt. */
export interface RepositoryAnalysisLease {
  readonly run: AnalysisRunReference;
  readonly token: string;
  readonly phase: AnalysisPhase;
}

/** Supplies the exact inventory from Git at the accepted revision. */
export interface PinnedSourceCodeRepositorySource {
  /** Verifies installation access and writes an exact tracked-tree inventory. */
  inventory(run: AnalysisRunReference, signal: AbortSignal): Promise<ArtifactDigest>;
  /** Reads a regular tracked blob using its inventory key or an explicitly identified Unicode path. */
  readFile(input: {
    readonly run: AnalysisRunReference;
    readonly inventory: ArtifactDigest;
    readonly path:
      | { readonly kind: 'inventory'; readonly value: string }
      | { readonly kind: 'text'; readonly value: string };
    readonly signal: AbortSignal;
  }): Promise<Uint8Array | undefined>;
  /** Resolves a verified inventory artifact with the accepted run identity. */
  readInventory(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]>;
}

/** Runs isolated SCIP using the verified inventory for the accepted commit. */
export interface RepositoryProjectIndexer {
  index(
    run: AnalysisRunReference,
    inventory: readonly TrackedRepositoryEntry[],
    signal: AbortSignal,
    inventoryDigest: ArtifactDigest,
  ): Promise<RepositoryIndexResult>;
}

/** Stores durable setup, verified inventory and project coverage under the current lease. */
export interface RepositoryAnalysisStore {
  leaseDue(now: number, workspaceId?: string): RepositoryAnalysisLease | undefined;
  inventoryFor(lease: RepositoryAnalysisLease): ArtifactDigest | undefined;
  saveInventory(
    lease: RepositoryAnalysisLease,
    inventory: readonly TrackedRepositoryEntry[],
    digest: ArtifactDigest,
  ): boolean;
  saveIndex(lease: RepositoryAnalysisLease, result: RepositoryIndexResult): boolean;
  /** Reads the sealed run and binds it to the caller's approved registry snapshot. */
  indexedRevision(run: AnalysisRunReference, registry: ArtifactDigest): IndexedRevision | undefined;

  fail(lease: RepositoryAnalysisLease, retryAt: number, inventoryReady: boolean): void;
}

/** Completes pinned inventory once, then records an outcome for each index scope. */
export class RepositoryAnalysis {
  constructor(
    private readonly deps: {
      readonly store: RepositoryAnalysisStore;
      readonly source: PinnedSourceCodeRepositorySource;
      readonly indexer: RepositoryProjectIndexer;
    },
  ) {}

  /** Resumes incomplete work at the accepted revision without a browser session. */
  async runDueWork(input: RunDueAnalysis): Promise<WorkerRunResult> {
    const lease = this.deps.store.leaseDue(input.now, input.workspaceId);
    if (lease === undefined) return { kind: WorkerRunKind.idle };
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(analysisAttemptTimeoutMs)]);
    let inventoryReady = lease.phase === AnalysisPhase.Index;
    try {
      const digest = inventoryReady
        ? this.deps.store.inventoryFor(lease)
        : await this.deps.source.inventory(lease.run, signal);
      if (digest === undefined) throw new Error('The sealed inventory is unavailable.');
      const inventory = await this.deps.source.readInventory(lease.run, digest, signal);
      signal.throwIfAborted();
      if (!inventoryReady) {
        inventoryReady = this.deps.store.saveInventory(lease, inventory, digest);
        if (!inventoryReady) return { kind: WorkerRunKind.processed };
      }
      const result = await this.deps.indexer.index(lease.run, inventory, signal, digest);
      signal.throwIfAborted();
      this.deps.store.saveIndex(lease, result);
    } catch {
      this.deps.store.fail(lease, input.now + 60_000, inventoryReady);
    }
    return { kind: WorkerRunKind.processed };
  }
}

/** Matches a complete repository inventory against the recorded Git tree entries. */
export class RepositoryInventory {
  /** Rejects ambiguous or incomplete directory structure before the inventory becomes visible. */
  static verify(entries: readonly TrackedRepositoryEntry[]): void {
    const entriesByPath = new Map(entries.map((entry) => [entry.path, entry]));
    if (entriesByPath.size !== entries.length)
      throw new Error('Duplicate tracked repository path.');
    for (const entry of entries) {
      const parts = entry.path.split('/');
      if (
        parts.some(
          (part) => part.length === 0 || part === '.' || part === '..' || part.includes('\0'),
        ) ||
        !/^[a-f0-9]{40}$/.test(entry.objectId) ||
        (parts.length > 1 && entriesByPath.get(parts.slice(0, -1).join('/'))?.mode !== '040000')
      )
        throw new Error('Invalid tracked repository inventory.');
    }
  }
}
