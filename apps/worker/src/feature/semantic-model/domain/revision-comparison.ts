import type { RecordId, Sha256, SnapshotId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { ArchitectureRevision } from '@narys/semantic-model/domain/architecture-comparison';

/** Source-backed declaration identity and content for one revision. */
export interface RevisionDeclaration {
  readonly id: RecordId;
  readonly path: string;
  readonly startByte: number;
  readonly symbol: string;
  readonly signature: string;
  readonly digest: Sha256;
}

/** The comparison inputs, including verified absence coverage. */
export interface RevisionComparisonInput {
  readonly snapshotId: SnapshotId;
  readonly repository: string;
  readonly completeness: 'complete' | 'partial';
  readonly records: readonly RevisionDeclaration[];
  readonly architecture?: ArchitectureRevision;
}

/** A path rename witnessed in the Git diff for this revision pair. */
export interface RevisionRename {
  readonly from: string;
  readonly to: string;
}

type UnmatchedChange =
  | { readonly kind: 'added'; readonly target: RecordId }
  | { readonly kind: 'removed'; readonly baseline: RecordId }
  | {
      readonly kind: 'undetermined';
      readonly reason: 'ambiguous-correspondence' | 'insufficient-coverage';
      readonly baseline?: RecordId;
      readonly target?: RecordId;
    };

export type RevisionDeclarationChange =
  | UnmatchedChange
  | {
      readonly kind: 'unchanged' | 'modified' | 'relocated';
      readonly baseline: RecordId;
      readonly target: RecordId;
    };

export interface RevisionComparisonResult {
  readonly baseline: SnapshotId;
  readonly target: SnapshotId;
  readonly changes: readonly RevisionDeclarationChange[];
}

/** Establishes pairwise continuity only for uniquely witnessed declarations. */
export class RevisionComparison {
  private constructor() {}

  public static between(
    baseline: RevisionComparisonInput,
    target: RevisionComparisonInput,
    renames: readonly RevisionRename[] = [],
  ): RevisionComparisonResult {
    if (baseline.repository !== target.repository) {
      throw new TypeError('Revision comparison requires one repository');
    }

    const renamedPaths = new Map<string, Set<string>>();
    for (const { from, to } of renames) {
      const paths = renamedPaths.get(from) ?? new Set<string>();
      paths.add(to);
      renamedPaths.set(from, paths);
    }

    const targetIndex = new Map<string, RevisionDeclaration[]>();
    for (const declaration of target.records) {
      const key = RevisionComparison.#anchor(declaration.path, declaration);
      const entries = targetIndex.get(key) ?? [];
      entries.push(declaration);
      targetIndex.set(key, entries);
    }
    const orderedBaseline = [...baseline.records].sort(RevisionComparison.#byId);
    const candidates = orderedBaseline.map((declaration) => {
      const paths = renamedPaths.get(declaration.path) ?? [declaration.path];
      return [...paths].flatMap(
        (path) => targetIndex.get(RevisionComparison.#anchor(path, declaration)) ?? [],
      );
    });
    const baselineCount = new Map<RecordId, number>();
    for (const matches of candidates) {
      for (const { id } of matches) baselineCount.set(id, (baselineCount.get(id) ?? 0) + 1);
    }

    const changes: RevisionDeclarationChange[] = orderedBaseline.map((declaration, index) => {
      const matches = candidates[index] ?? [];
      const [match] = matches;
      if (!match) {
        return target.completeness === 'complete'
          ? { kind: 'removed', baseline: declaration.id }
          : { kind: 'undetermined', baseline: declaration.id, reason: 'insufficient-coverage' };
      }
      if (matches.length > 1 || baselineCount.get(match.id) !== 1) {
        return {
          kind: 'undetermined',
          baseline: declaration.id,
          reason: 'ambiguous-correspondence',
        };
      }
      return {
        kind: RevisionComparison.#classify(declaration, match),
        baseline: declaration.id,
        target: match.id,
      };
    });
    for (const declaration of [...target.records].sort(RevisionComparison.#byId)) {
      if (baselineCount.has(declaration.id)) continue;
      changes.push(
        baseline.completeness === 'complete'
          ? { kind: 'added', target: declaration.id }
          : { kind: 'undetermined', target: declaration.id, reason: 'insufficient-coverage' },
      );
    }
    return Object.freeze({
      baseline: baseline.snapshotId,
      target: target.snapshotId,
      changes: Object.freeze(changes.map((change) => Object.freeze(change))),
    });
  }

  static #anchor(path: string, declaration: RevisionDeclaration): string {
    return CanonicalIdentity.tuple([path, declaration.symbol, declaration.signature]);
  }

  static #byId(this: void, left: RevisionDeclaration, right: RevisionDeclaration): number {
    return left.id < right.id ? -1 : Number(left.id > right.id);
  }

  static #classify(
    baseline: RevisionDeclaration,
    target: RevisionDeclaration,
  ): 'unchanged' | 'modified' | 'relocated' {
    if (baseline.digest !== target.digest) return 'modified';
    return baseline.path === target.path ? 'unchanged' : 'relocated';
  }
}
