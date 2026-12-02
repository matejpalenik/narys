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
