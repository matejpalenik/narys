import type { SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';

export const sealVerifierVersion = 1;

/** Identifies the persisted payload certified by full verification of an admitted seal. */
export interface VerifiedSirSeal {
  readonly workspaceId: string;
  readonly snapshotKey: string;
  readonly snapshotId: SnapshotId;
  readonly schemaVersion: ReadableSirSnapshot['schemaVersion'];
  readonly sourceRevisionId: string;
  readonly headerDigest: string;
  readonly payloadVersion: string;
  readonly verifierVersion: typeof sealVerifierVersion;
}
