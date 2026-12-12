import type { ArtifactDigest } from '@narys/shared/architecture';
import { createHash, createHmac } from 'node:crypto';
import { GitTreePath } from '@narys/shared/architecture';
import {
  StructureReadError,
  type StructureReadControl,
} from '@narys/projection/structural-projection-read';
import {
  PinnedFilesPageSchema,
  type PinnedFilesPage,
  type PinnedFilesRequest,
} from '../../repository-files-contract';
import {
  GitInventory,
  type GitInventoryOrigin,
} from '@narys/shared/architecture/infrastructure/analysis/git-inventory';
import {
  ArtifactReadLimit,
  type LocalExtractionArtifacts,
} from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';

/** Provides one authorized page of exact tracked entries independent of semantic coverage. */
export class PinnedInventoryFiles {
  static readonly #pageSize = 64 as const;
  readonly #artifacts: LocalExtractionArtifacts;
  readonly #secret: string;

  public constructor(artifacts: LocalExtractionArtifacts, secret: string) {
    this.#artifacts = artifacts;
    this.#secret = secret;
  }

  /** Returns absence until the pinned inventory exists or if the selection does not bind to it. */
  public async page(
    origin: GitInventoryOrigin,
    input: Pick<PinnedFilesRequest, 'directory' | 'search' | 'cursor'>,
  ): Promise<PinnedFilesPage | undefined> {
    const inventory = await this.#read(origin);
    if (inventory === undefined) return undefined;
    const { digest, entries } = inventory;
    const id = (path: string) =>
      this.#uuid(
        createHash('sha256')
          .update(JSON.stringify([digest, path]))
          .digest('hex'),
      );
    const directory =
      input.directory === undefined
        ? ''
        : entries.find((entry) => entry.mode === '040000' && id(entry.path) === input.directory)
            ?.path;
    if (directory === undefined) return undefined;
    const prefix = directory === '' ? '' : directory + '/';
    const query =
      input.search === undefined ? undefined : GitTreePath.searchText(input.search).toLowerCase();
    const members = entries
      .filter(
        ({ path }) =>
          path !== directory &&
          path.startsWith(prefix) &&
          (query === undefined
            ? !path.slice(prefix.length).includes('/')
            : path.toLowerCase().includes(query)),
      )
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const cursor = (offset: number) =>
      this.#uuid(
        createHmac('sha256', this.#secret)
          .update(JSON.stringify(['narys-files-page-v1', digest, directory, query, offset]))
          .digest('hex'),
      );
    const size = PinnedInventoryFiles.#pageSize;
    let offset = 0;
    if (input.cursor !== undefined) {
      for (offset = size; offset < members.length; offset += size) {
        if (input.cursor === cursor(offset)) break;
      }
      if (offset >= members.length) return undefined;
    }
    return PinnedFilesPageSchema.parse({
      revision: origin.commit,
      inventoryId: digest,
      entries: members.slice(offset, offset + size).map(({ path, mode }) => ({
        id: id(path),
        path: GitTreePath.display(path),
        sourcePath: GitTreePath.forSourceUrl(path),
        mode,
      })),
      nextCursor: offset + size < members.length ? cursor(offset + size) : null,
    });
  }

  /** Reads the entire verified inventory once, before semantic membership or Files pagination. */
  async #read(
    origin: GitInventoryOrigin,
    control?: StructureReadControl,
  ): Promise<
    | {
        readonly digest: ArtifactDigest;
        readonly entries: ReturnType<typeof GitInventory.read>['entries'];
      }
    | undefined
  > {
    control?.charge('items', 0);
    try {
      const digest = await this.#artifacts.inventoryDigest(origin);
      if (digest === undefined) return undefined;
      const bytes = await this.#artifacts.read(
        digest,
        control === undefined
          ? undefined
          : {
              maxBytes: control.remaining('bytes'),
              signal: control.signal,
            },
      );
      control?.charge('bytes', bytes.byteLength);
      const { entries } = GitInventory.read(bytes, origin);
      control?.charge('items', entries.length);
      return { digest, entries };
    } catch (error) {
      if (control === undefined || error instanceof StructureReadError) throw error;
      control.charge('items', 0);
      if (error instanceof ArtifactReadLimit) throw new StructureReadError('reader-limit');
      throw new StructureReadError('storage-failure');
    }
  }

  /** Recovers representable paths for the workspace-index projection's canonical source modules. */
  public async projectionInventory(
    origin: GitInventoryOrigin,
    control?: StructureReadControl,
  ): Promise<
    | {
        readonly id: ArtifactDigest;
        readonly trackedPaths: ReadonlySet<string>;
      }
    | undefined
  > {
    const inventory = await this.#read(origin, control);
    if (inventory === undefined) return undefined;
    const trackedPaths = new Set<string>();
    for (const entry of inventory.entries) {
      if (entry.mode !== '100644' && entry.mode !== '100755') continue;
      const path = GitTreePath.toText(entry.path);
      if (path !== undefined) trackedPaths.add(path);
    }
    return { id: inventory.digest, trackedPaths };
  }

  #uuid(hash: string): string {
    return [
      hash.slice(0, 8),
      hash.slice(8, 12),
      '4' + hash.slice(13, 16),
      '8' + hash.slice(17, 20),
      hash.slice(20, 32),
    ].join('-');
  }
}
