import type { RecordId, SnapshotId } from '@narys/semantic-model';
import type { ContextSelection, PrimaryNode, RelationEdge } from './generated/model';

export type OverviewScope =
  | { readonly kind: 'overview' | 'modules' }
  | {
      readonly kind:
        | 'structure'
        | 'capabilities'
        | 'implementations'
        | 'participants'
        | 'references'
        | 'dependencies';
      readonly anchorId: RecordId;
    };

export interface OverviewQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly scope: OverviewScope;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface OverviewEntry {
  readonly node: PrimaryNode;
  readonly recordId: RecordId;
  readonly interpreted: boolean;
  readonly destinations: readonly OverviewScope[];
  readonly gapReasons: readonly string[];
  readonly referenceSupportIds: readonly string[];
  readonly locations: readonly {
    readonly id: RecordId;
    readonly path: string;
    readonly startLine: number;
    readonly endLine: number;
  }[];
  readonly gapIds: readonly RecordId[];
}

export interface OverviewPage {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly scope: OverviewScope;
  readonly scopeId: string;
  readonly pageId: string;
  readonly repository: string;
  readonly revision: string;
  readonly anchor?: OverviewEntry;
  readonly entries: readonly OverviewEntry[];
  readonly edges: readonly RelationEdge[];
  /** Source spans by association or resolved written occurrence, kept separate from node evidence. */
  readonly relationshipSources: Readonly<Record<string, OverviewEntry['locations']>>;
  readonly unresolvedReferences: readonly {
    readonly id: RecordId;
    readonly specifier: string;
    readonly locations: OverviewEntry['locations'];
  }[];
  readonly nextCursor?: string;
  readonly limitations: readonly (
    | 'partial-coverage'
    | 'context-excluded'
    | 'missing-evidence'
    | 'unresolved-reference'
    | 'off-page'
  )[];
}
