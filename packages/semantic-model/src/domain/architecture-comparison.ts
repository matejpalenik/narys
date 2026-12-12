import type { AssociationId, RecordId, Sha256, SnapshotId } from '@narys/semantic-model';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';

const maximumComparisonEntries = 20_000;

export const architectureKinds = [
  RecordKinds.System,
  RecordKinds.Application,
  RecordKinds.Component,
  RecordKinds.DataResource,
  RecordKinds.SourceModule,
  RecordKinds.TypeDeclaration,
  RecordKinds.InterfaceDeclaration,
  RecordKinds.ClassDeclaration,
  RecordKinds.Callable,
  RecordKinds.Operation,
] as const;
export const architecturePredicates = [
  AssociationKinds.StructuralPart,
  AssociationKinds.Declares,
  AssociationKinds.DependsOn,
  AssociationKinds.ExposesOperation,
  AssociationKinds.ImplementedBy,
] as const;
export const architectureComparisonVersion = 'narys-architecture-comparison/v1';
export const architectureComparisonPolicy = 'narys-source-correspondence/v2';
export const legacyArchitectureComparisonPolicy = 'narys-source-correspondence/v1';

export type ArchitectureKind = (typeof architectureKinds)[number];
export type ArchitecturePredicate = (typeof architecturePredicates)[number];

/** Source-supported correspondence fields and the compared facts for one canonical record. */
export interface ArchitectureObservation {
  readonly id: RecordId;
  readonly kind: ArchitectureKind;
  readonly label: string;
  readonly anchor?: {
    readonly path: string;
    readonly symbol: string;
    readonly rule: 'declaration' | 'source-anchored-role';
  };
  readonly shape: Sha256;
  readonly source?: Sha256;
  readonly evidenceIds: readonly RecordId[];
}

/** An original canonical relationship and the evidence supporting that exact pair. */
export interface ArchitectureRelationship {
  readonly id: AssociationId;
  readonly kind: ArchitecturePredicate;
  readonly sourceId: RecordId;
  readonly targetId: RecordId;
  readonly evidenceIds: readonly RecordId[];
}

/** A bounded projection of a verified tracked Git inventory. */
export interface ArchitectureSourceInventory {
  readonly digest: string;
  readonly entries: readonly {
    readonly path: string | null;
    readonly mode: '040000' | '100644' | '100755' | '120000' | '160000';
    readonly objectId: string;
  }[];
}

/** One checked snapshot and its explicit coverage of the described architecture. */
export interface ArchitectureRevision {
  readonly snapshotId: SnapshotId;
  readonly repository: string;
  readonly revision: string;
  readonly compatibility: string;
  readonly scopeId: RecordId;
  readonly subjects: readonly ArchitectureObservation[];
  readonly relationships: readonly ArchitectureRelationship[];
  readonly completeKinds: readonly ArchitectureKind[];
  readonly completePredicates: readonly ArchitecturePredicate[];
  readonly sourceInventory?: ArchitectureSourceInventory;
}

export interface ArchitectureComparisonPurpose {
  readonly kind: 'branch-landing' | 'pull-request-contribution' | 'same-revision-correction';
  readonly integrationId: string;
}

/** A path move established for the compared Git revisions with its original evidence reference. */
export interface ArchitecturePathMove {
  readonly before: string;
  readonly after: string;
  readonly evidence: string;
}

type Unmatched<Value> =
  | { readonly kind: 'added'; readonly after: Value; readonly assessedAt: RecordId }
  | { readonly kind: 'removed'; readonly before: Value; readonly assessedAt: RecordId }
  | {
      readonly kind: 'undetermined';
      readonly reason: 'insufficient-coverage' | 'insufficient-evidence';
      readonly before?: Value;
      readonly after?: Value;
    };

export type ArchitectureSubjectChange =
  | Unmatched<ArchitectureObservation>
  | {
      readonly kind: 'undetermined';
      readonly reason: 'ambiguous-correspondence';
      readonly before?: ArchitectureObservation;
      readonly competingBefore: readonly ArchitectureObservation[];
      readonly candidates: readonly ArchitectureObservation[];
    }
  | {
      readonly kind: 'unchanged' | 'modified' | 'relocated' | 'source-only';
      readonly before: ArchitectureObservation;
      readonly after: ArchitectureObservation;
      readonly correspondence: {
        readonly rule: 'declaration' | 'source-anchored-role' | 'verified-path-move';
        readonly move?: ArchitecturePathMove;
      };
    };

export type ArchitectureRelationshipChange =
  | Unmatched<ArchitectureRelationship>
  | {
      readonly kind: 'unchanged';
      readonly before: ArchitectureRelationship;
      readonly after: ArchitectureRelationship;
    };

type Coverage = Pick<ArchitectureRevision, 'scopeId' | 'completeKinds' | 'completePredicates'>;

/** A deterministic comparison with exact side identity, applicable policy and original evidence. */
export interface ArchitectureComparisonResult {
  readonly schemaVersion: typeof architectureComparisonVersion;
  readonly policyVersion:
    typeof architectureComparisonPolicy | typeof legacyArchitectureComparisonPolicy;
  readonly pairId: string;
  readonly purpose: ArchitectureComparisonPurpose;
  readonly baseline: SnapshotId;
  readonly target: SnapshotId;
  readonly nature: 'source-revision' | 'same-revision-knowledge';
  readonly outcome: 'compared' | 'incompatible' | 'work-limited';
  readonly baselineCoverage: Coverage;
  readonly targetCoverage: Coverage;
  readonly subjectChanges: readonly ArchitectureSubjectChange[];
  readonly relationshipChanges: readonly ArchitectureRelationshipChange[];
}

/** An immutable pair reference used to bind access before reading its comparison result. */
export type ArchitecturePairReference = Pick<
  ArchitectureComparisonResult,
  'pairId' | 'baseline' | 'target'
>;

/** Bounded review data from an exact pair with the full compared scope counts. */
export interface ArchitecturePairPreview extends ArchitectureComparisonResult {
  readonly subjectCount: number;
  readonly relationshipCount: number;
  readonly changedSubjectCount: number;
  readonly changedRelationshipCount: number;
  /** Names for the visible relationship endpoints, resolved under each exact side's seal. */
  readonly relationshipLabels?: Readonly<
    Record<'baseline' | 'target', readonly Pick<ArchitectureObservation, 'id' | 'label'>[]>
  >;
}

/** Compares admissible semantic observations without consulting presentation or mutable repository state. */
export class ArchitectureComparison {
  public static compare(
    baseline: ArchitectureRevision,
    target: ArchitectureRevision,
    purpose: ArchitectureComparisonPurpose,
    witnessedMoves: readonly ArchitecturePathMove[] = [],
  ): ArchitectureComparisonResult {
    if (baseline.repository !== target.repository)
      throw new TypeError('An architecture comparison requires one repository');
    const schemaVersion = architectureComparisonVersion;
    const workload =
      baseline.subjects.length +
      target.subjects.length +
      baseline.relationships.length +
      target.relationships.length +
      witnessedMoves.length;
    const inventorySize =
      (baseline.sourceInventory?.entries.length ?? 0) +
      (target.sourceInventory?.entries.length ?? 0);
    const outcome =
      workload > maximumComparisonEntries || inventorySize > maximumComparisonEntries
        ? 'work-limited'
        : baseline.compatibility === target.compatibility
          ? 'compared'
          : 'incompatible';
    const moves = ArchitectureComparison.#pathMoves(
      outcome !== 'compared'
        ? []
        : witnessedMoves.length > 0
          ? witnessedMoves
          : ArchitectureComparison.#unchangedBlobMoves(baseline, target),
    );
    const pair = {
      schemaVersion,
      policyVersion: architectureComparisonPolicy,
      pairId:
        'pair:' +
        CanonicalIdentity.sha256(
          CanonicalIdentity.serialize(
            [
              schemaVersion,
              architectureComparisonPolicy,
              baseline.repository,
              purpose,
              baseline.snapshotId,
              target.snapshotId,
              outcome === 'compared'
                ? [...moves.values()].sort((a, b) =>
                    a.before < b.before ? -1 : Number(a.before > b.before),
                  )
                : outcome,
            ],
            'preserve',
          ),
        ),
      purpose,
      baseline: baseline.snapshotId,
      target: target.snapshotId,
      nature: baseline.revision === target.revision ? 'same-revision-knowledge' : 'source-revision',
      baselineCoverage: ArchitectureComparison.#coverage(baseline),
      targetCoverage: ArchitectureComparison.#coverage(target),
    } as const;
    if (outcome !== 'compared')
      return {
        ...pair,
        outcome,
        subjectChanges: [],
        relationshipChanges: [],
      };
    const { changes, matches } = ArchitectureComparison.#subjects(baseline, target, moves);
    return {
      ...pair,
      outcome: 'compared',
      subjectChanges: changes,
      relationshipChanges: ArchitectureComparison.#relationships(
        baseline,
        target,
        matches,
        changes,
      ),
    };
  }

  static #coverage(revision: ArchitectureRevision): Coverage {
    return {
      scopeId: revision.scopeId,
      completeKinds: [...new Set(revision.completeKinds)].sort(),
      completePredicates: [...new Set(revision.completePredicates)].sort(),
    };
  }

  static #unchangedBlobMoves(
    baseline: ArchitectureRevision,
    target: ArchitectureRevision,
  ): readonly ArchitecturePathMove[] {
    const before = baseline.sourceInventory;
    const after = target.sourceInventory;
    if (before === undefined || after === undefined || baseline.revision === target.revision)
      return [];
    const beforePaths = new Set(before.entries.map(({ path }) => path));
    const afterPaths = new Set(after.entries.map(({ path }) => path));
    const supported = (revision: ArchitectureRevision) =>
      new Set(
        revision.subjects.flatMap(({ anchor, kind }) =>
          kind === RecordKinds.SourceModule && anchor !== undefined ? [anchor.path] : [],
        ),
      );
    const sourceModules = supported(baseline);
    const targetModules = supported(target);
    const uniqueFiles = (inventory: ArchitectureSourceInventory) => {
      const byBlob = new Map<string, ArchitectureSourceInventory['entries'][number] | undefined>();
      for (const entry of inventory.entries) {
        if (entry.mode === '100644' || entry.mode === '100755')
          byBlob.set(entry.objectId, byBlob.has(entry.objectId) ? undefined : entry);
      }
      return byBlob;
    };
    const next = uniqueFiles(after);
    return [...uniqueFiles(before)].flatMap(([blob, left]) => {
      const right = next.get(blob);
      if (
        left?.path == null ||
        right?.path == null ||
        left.mode !== right.mode ||
        !sourceModules.has(left.path) ||
        !targetModules.has(right.path) ||
        beforePaths.has(right.path) ||
        afterPaths.has(left.path)
      )
        return [];
      return [
        {
          before: left.path,
          after: right.path,
          evidence: CanonicalIdentity.tuple(['git-blob', before.digest, after.digest, blob]),
        },
      ];
    });
  }

  static #pathMoves(paths: readonly ArchitecturePathMove[]): Map<string, ArchitecturePathMove> {
    const byBefore = new Map<string, ArchitecturePathMove>();
    const byAfter = new Map<string, string>();
    for (const move of paths) {
      const existing = byBefore.get(move.before);
      if (
        move.evidence.length === 0 ||
        existing !== undefined ||
        byAfter.has(move.after) ||
        move.before === move.after
      )
        throw new TypeError('Comparison requires distinct, evidenced Git path moves');
      byBefore.set(move.before, move);
      byAfter.set(move.after, move.before);
    }
    return byBefore;
  }

  static #subjects(
    baseline: ArchitectureRevision,
    target: ArchitectureRevision,
    moves: ReadonlyMap<string, ArchitecturePathMove>,
  ): { changes: ArchitectureSubjectChange[]; matches: Map<RecordId, RecordId> } {
    const changes: ArchitectureSubjectChange[] = [];
    const matches = new Map<RecordId, RecordId>();
    const unanchoredBefore = new Set<ArchitectureKind>();
    const unanchoredAfter = new Set<ArchitectureKind>();
    const before = ArchitectureComparison.#byAnchor(baseline.subjects, moves, (before) => {
      unanchoredBefore.add(before.kind);
      changes.push({ kind: 'undetermined', reason: 'insufficient-evidence', before });
    });
    const after = ArchitectureComparison.#byAnchor(target.subjects, new Map(), (after) => {
      unanchoredAfter.add(after.kind);
      changes.push({ kind: 'undetermined', reason: 'insufficient-evidence', after });
    });
    for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
      const previous = before.get(key) ?? [];
      const current = after.get(key) ?? [];
      const [old] = previous;
      const [next] = current;
      if (old === undefined) {
        for (const after of current)
          changes.push(
            baseline.completeKinds.includes(after.kind) && !unanchoredBefore.has(after.kind)
              ? { kind: 'added', after, assessedAt: baseline.scopeId }
              : { kind: 'undetermined', after, reason: 'insufficient-coverage' },
          );
      } else if (next === undefined) {
        for (const before of previous)
          changes.push(
            target.completeKinds.includes(before.kind) && !unanchoredAfter.has(before.kind)
              ? { kind: 'removed', before, assessedAt: target.scopeId }
              : { kind: 'undetermined', before, reason: 'insufficient-coverage' },
          );
      } else if (previous.length !== 1 || current.length !== 1) {
        changes.push({
          kind: 'undetermined',
          reason: 'ambiguous-correspondence',
          before: old,
          competingBefore: previous,
          candidates: current,
        });
      } else {
        const move = old.anchor === undefined ? undefined : moves.get(old.anchor.path);
        const rule =
          move === undefined ? (old.anchor?.rule ?? 'declaration') : 'verified-path-move';
        const kind =
          old.shape !== next.shape
            ? 'modified'
            : old.source !== undefined && next.source !== undefined && old.source !== next.source
              ? 'source-only'
              : move === undefined
                ? 'unchanged'
                : 'relocated';
        matches.set(old.id, next.id);
        changes.push({
          kind,
          before: old,
          after: next,
          correspondence: { rule, ...(move === undefined ? {} : { move }) },
        });
      }
    }
    return { changes, matches };
  }

  static #byAnchor(
    records: readonly ArchitectureObservation[],
    moves: ReadonlyMap<string, ArchitecturePathMove>,
    unavailable: (record: ArchitectureObservation) => void,
  ): Map<string, ArchitectureObservation[]> {
    const index = new Map<string, ArchitectureObservation[]>();
    for (const record of records.toSorted(ArchitectureComparison.#byId)) {
      const { anchor } = record;
      if (anchor === undefined || record.evidenceIds.length === 0) {
        unavailable(record);
        continue;
      }
      const path = moves.get(anchor.path)?.after ?? anchor.path;
      const key = CanonicalIdentity.tuple([path, record.kind, anchor.symbol, anchor.rule]);
      const bucket = index.get(key) ?? [];
      bucket.push(record);
      index.set(key, bucket);
    }
    return index;
  }

  static #relationships(
    baseline: ArchitectureRevision,
    target: ArchitectureRevision,
    matches: ReadonlyMap<RecordId, RecordId>,
    subjects: readonly ArchitectureSubjectChange[],
  ): readonly ArchitectureRelationshipChange[] {
    const changes: ArchitectureRelationshipChange[] = [];
    const next = new Map(target.relationships.map((edge) => [edge.id, edge]));
    const visited = new Set<AssociationId>();
    const matchedAfter = new Set(matches.values());
    const absentBefore = new Map<RecordId, RecordId>();
    const absentAfter = new Map<RecordId, RecordId>();
    for (const change of subjects) {
      if (change.kind === 'added') absentBefore.set(change.after.id, change.assessedAt);
      if (change.kind === 'removed') absentAfter.set(change.before.id, change.assessedAt);
    }
    for (const before of baseline.relationships.toSorted(ArchitectureComparison.#byId)) {
      const source = matches.get(before.sourceId);
      const end = matches.get(before.targetId);
      if (source === undefined || end === undefined) {
        const assessedAt = absentAfter.get(before.sourceId) ?? absentAfter.get(before.targetId);
        changes.push(
          assessedAt === undefined
            ? { kind: 'undetermined', before, reason: 'insufficient-evidence' }
            : { kind: 'removed', before, assessedAt },
        );
        continue;
      }
      const id = CanonicalIdentity.associationId(before.kind, source, end);
      const after = next.get(id);
      if (after !== undefined) {
        visited.add(id);
        changes.push({ kind: 'unchanged', before, after });
      } else
        changes.push(
          target.completePredicates.includes(before.kind)
            ? { kind: 'removed', before, assessedAt: target.scopeId }
            : { kind: 'undetermined', before, reason: 'insufficient-coverage' },
        );
    }
    for (const after of target.relationships.toSorted(ArchitectureComparison.#byId)) {
      if (visited.has(after.id)) continue;
      if (!matchedAfter.has(after.sourceId) || !matchedAfter.has(after.targetId)) {
        const assessedAt = absentBefore.get(after.sourceId) ?? absentBefore.get(after.targetId);
        changes.push(
          assessedAt === undefined
            ? { kind: 'undetermined', after, reason: 'insufficient-evidence' }
            : { kind: 'added', after, assessedAt },
        );
      } else
        changes.push(
          baseline.completePredicates.includes(after.kind)
            ? { kind: 'added', after, assessedAt: baseline.scopeId }
            : { kind: 'undetermined', after, reason: 'insufficient-coverage' },
        );
    }
    return changes;
  }

  static #byId(this: void, left: { readonly id: string }, right: { readonly id: string }): number {
    return left.id < right.id ? -1 : Number(left.id > right.id);
  }
}
