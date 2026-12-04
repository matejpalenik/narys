import type { ArtifactDigest } from './repository-analysis';
import type { ResolvedBinding } from './extraction-ports';
import type { StartingMap } from '../domain/observations';

/** One verified target to retain while checking later declaration candidates for ambiguity. */
export interface MappingJoinMatch {
  readonly map: StartingMap;
  readonly binding: ResolvedBinding & { readonly relationshipId: string };
}

/** A checkpoint is committed with the exact rows produced by that step. */
export type MappingCompositionCheckpoint =
  | {
      readonly phase: 'receipts';
      readonly project: string;
      readonly ordinal: number;
      readonly coverage: ArtifactDigest;
    }
  | {
      readonly phase: 'joins';
      readonly after: string;
      readonly targetPath: number;
      readonly targetAfter: string;
      readonly match?: MappingJoinMatch | null;
      readonly coverage: ArtifactDigest;
    }
  | {
      readonly phase: 'groups' | 'edges';
      readonly after: string;
      readonly coverage: ArtifactDigest;
    }
  | {
      readonly phase: 'digest';
      readonly kind: string;
      readonly after: string;
      readonly graph: ArtifactDigest;
      readonly coverage: ArtifactDigest;
      readonly findings: number;
    }
  | {
      readonly phase: 'pages';
      readonly graph: ArtifactDigest;
      readonly coverage: ArtifactDigest;
      readonly findings: number;
      readonly scope: string;
      readonly cursor: string;
      readonly element: string;
      readonly edge: string;
    }
  | {
      readonly phase: 'claims';
      readonly graph: ArtifactDigest;
      readonly coverage: ArtifactDigest;
      readonly findings: number;
      readonly after: string;
    }
  | {
      readonly phase: 'sealed';
      readonly graph: ArtifactDigest;
      readonly coverage: ArtifactDigest;
      readonly findings: number;
    };
