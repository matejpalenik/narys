import { createHash } from 'node:crypto';

import type { SourceCodeRepositoryDescriptor } from './repository-reader';

/** Identifies exact bytes in the worker-owned artifact store. */
export type ArtifactDigest = string & { readonly artifactDigest: unique symbol };

/** Creates and checks content addresses for artifact store keys. */
export class ArtifactIdentity {
  private constructor() {}

  public static digest(content: string | Uint8Array): ArtifactDigest {
    // Node's SHA-256 hex encoder always returns the canonical artifact key format.
    return createHash('sha256').update(content).digest('hex') as ArtifactDigest;
  }

  public static isDigest(value: string): value is ArtifactDigest {
    return /^[a-f0-9]{64}$/.test(value);
  }
}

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
