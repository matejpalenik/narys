import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArtifactDigest } from '../../application/repository-analysis-contract';
import type { GitInventoryOrigin } from './git-inventory';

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
  async read(digest: ArtifactDigest): Promise<Buffer> {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid artifact identity.');
    const bytes = await readFile(join(this.directory, digest));
    if (this.digest(bytes) !== digest) throw new Error('Artifact content changed.');
    return bytes;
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
