import type { SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';

// Version 5 binds directory-backed records. Older seals keep their original interpretation.
export const sealVerifierVersion = 5;

/** Identifies the persisted payload certified by full verification of an admitted seal. */
export interface VerifiedSirSeal {
  readonly workspaceId: string;
  readonly snapshotKey: string;
  readonly snapshotId: SnapshotId;
  readonly schemaVersion: ReadableSirSnapshot['schemaVersion'];
  readonly sourceRevisionId: string;
  readonly headerDigest: string;
  readonly payloadVersion: string;
  readonly verifierVersion: 1 | 2 | 3 | 4 | typeof sealVerifierVersion;
}
