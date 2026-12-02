import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArtifactDigest } from '../../application/repository-analysis';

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

  private digest(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }
}
