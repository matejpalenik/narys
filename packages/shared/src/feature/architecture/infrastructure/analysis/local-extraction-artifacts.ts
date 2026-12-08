import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArtifactDigest } from '../../application/repository-analysis-contract';
import type { GitInventoryOrigin } from './git-inventory';

/** A committed artifact exceeded the caller's remaining read allowance. */
export class ArtifactReadLimit extends Error {}

/** Retains worker-owned artifacts under their verified content digest. */
export class LocalExtractionArtifacts {
  constructor(private readonly directory: string) {}

  /** Saves exact bytes behind an atomic content-addressed path. */
  async write(bytes: Uint8Array): Promise<ArtifactDigest> {
    // All values returned by digest are lowercase hexadecimal SHA-256 values.
    const digest = this.digest(bytes) as ArtifactDigest;
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const scratch = await mkdtemp(join(this.directory, '.staging-'));
    try {
      const artifact = join(scratch, 'artifact');
      await writeFile(artifact, bytes, { mode: 0o600 });
      await rename(artifact, join(this.directory, digest));
      return digest;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** Validates persisted identity and exact bytes before returning an artifact. */
  async read(
    digest: ArtifactDigest,
    budget?: { readonly maxBytes: number; readonly signal: AbortSignal },
  ): Promise<Buffer> {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid artifact identity.');
    const path = join(this.directory, digest);
    const bytes =
      budget === undefined ? await readFile(path) : await this.readBounded(path, budget);
    if (this.digest(bytes) !== digest) throw new Error('Artifact content changed.');
    return bytes;
  }

  private async readBounded(
    path: string,
    { maxBytes, signal }: { readonly maxBytes: number; readonly signal: AbortSignal },
  ): Promise<Buffer> {
    signal.throwIfAborted();
    const file = await open(path, 'r');
    try {
      const { size } = await file.stat();
      if (size > maxBytes) throw new ArtifactReadLimit('Artifact exceeds the read allowance.');
      const bytes = Buffer.alloc(size);
      let offset = 0;
      while (offset < size) {
        signal.throwIfAborted();
        const { bytesRead } = await file.read(bytes, offset, size - offset, offset);
        if (bytesRead === 0) throw new Error('Artifact content changed.');
        offset += bytesRead;
      }
      signal.throwIfAborted();
      if ((await file.stat()).size !== size) throw new Error('Artifact content changed.');
      return bytes;
    } finally {
      await file.close();
    }
  }

  /** Publishes one immutable inventory digest after the complete tracked tree is stored. */
  async pinInventory(origin: GitInventoryOrigin, digest: ArtifactDigest): Promise<void> {
    const scratch = await mkdtemp(join(this.directory, '.inventory-'));
    try {
      const pointer = join(scratch, 'digest');
      await writeFile(pointer, digest, { mode: 0o600 });
      try {
        await link(pointer, this.inventoryPath(origin));
      } catch (error) {
        if (!this.hasCode(error, 'EEXIST') || (await this.inventoryDigest(origin)) !== digest)
          throw error;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** Returns the digest only once the entire inventory was published for this commit. */
  async inventoryDigest(origin: GitInventoryOrigin): Promise<ArtifactDigest | undefined> {
    try {
      const data = await readFile(this.inventoryPath(origin), 'utf8');
      if (!/^[a-f0-9]{64}$/.test(data)) throw new Error('Invalid pinned inventory digest.');
      return data as ArtifactDigest;
    } catch (error) {
      if (this.hasCode(error, 'ENOENT')) return undefined;
      throw error;
    }
  }

  private inventoryPath({ workspaceId, repositoryId, commit }: GitInventoryOrigin): string {
    return join(
      this.directory,
      'inventory-' + this.digest(Buffer.from(JSON.stringify([workspaceId, repositoryId, commit]))),
    );
  }

  private hasCode(error: unknown, code: string): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
  }

  private digest(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }
}
