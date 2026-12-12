import type { TrackedRepositoryEntry } from '../domain/repository-analysis';
import type { AnalysisRunReference, ArtifactDigest } from './repository-analysis-contract';

/** A temporary upstream failure during an authorized pinned source operation. */
export class PinnedSourceTemporarilyUnavailable extends Error {
  public constructor() {
    super('The pinned Git source is temporarily unavailable.');
    this.name = 'PinnedSourceTemporarilyUnavailable';
  }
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
  /** Reads a bounded UTF-8 window and the digest of the original pinned blob. */
  readFileWindow?(input: ReadPinnedSourceWindow): Promise<PinnedSourceWindow | undefined>;
  /** Resolves a verified inventory artifact with the accepted run identity. */
  readInventory(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]>;
}

/** Extends an authorized pinned read with a byte cursor and one transfer budget. */
export interface ReadPinnedSourceWindow {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly path: { readonly kind: 'inventory' | 'text'; readonly value: string };
  readonly signal: AbortSignal;
  readonly startByte: number;
  readonly maximumBytes: number;
}

/** Provides one exact window of a pinned source file and its continuation boundary. */
export interface PinnedSourceWindow {
  readonly bytes: Uint8Array;
  readonly endByte: number;
  readonly fileSha256: string;
  readonly hasMore: boolean;
  /** One-based line number at the start of the returned bytes. */
  readonly startLine?: number;
  /** Omitted prefix contains only whitespace and complete single-line comments. */
  readonly triviaPrefix?: boolean;
}

/** Matches a complete repository inventory against the recorded Git tree entries. */
export class RepositoryInventory {
  /** Rejects ambiguous or incomplete directory structure before the inventory becomes visible. */
  public static verify(entries: readonly TrackedRepositoryEntry[]): void {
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
