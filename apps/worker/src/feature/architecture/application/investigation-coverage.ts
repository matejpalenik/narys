import type { RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { ExtractionStatus, SemanticBindingResult } from '../../semantic-model/index';

import type { InvestigationScope } from './repository-investigation';

/** Links the private review to the pinned inputs and the exact candidate produced from them. */
interface InvestigationReviewInput {
  readonly extraction: ExtractionStatus;
  readonly scope: InvestigationScope;
  readonly sourceScopeDigest: string | undefined;
  readonly structure: Snapshot;
  readonly candidateId: Snapshot['snapshotId'];
  readonly records: ReadonlyMap<RecordId, SirRecord>;
  readonly binding: SemanticBindingResult | undefined;
  readonly findingsDigest: string | undefined;
  readonly bindingDigest: string | undefined;
  readonly limitationCode: string | undefined;
}

interface CheckedPath {
  readonly sha256: string;
  compiler?: {
    readonly moduleId: RecordId<typeof RecordKinds.SourceModule>;
    readonly evidenceId: RecordId<typeof RecordKinds.SourceSpan>;
  };
  readonly bound: Set<RecordId<typeof RecordKinds.SourceSpan>>;
  readonly withheld: Set<RecordId<typeof RecordKinds.SourceSpan>>;
}

type ReviewedFinding = SemanticBindingResult['dispositions'][number] & {
  readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly limitations: readonly {
    readonly reason: string;
    readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  }[];
};

type ReviewedPath = InvestigationScope['included'][number] & {
  readonly compiler:
    | ({ readonly status: 'recorded' } & NonNullable<CheckedPath['compiler']>)
    | { readonly status: 'unexamined'; readonly reason: 'no-structural-module' };
  readonly semantic:
    | { readonly status: 'unexamined'; readonly reason: string }
    | {
        readonly status: 'checked-citations';
        readonly boundEvidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
        readonly withheldEvidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
      };
};

type InvestigationReview = {
  readonly version: 'narys-investigation-review/v1';
  readonly runId: string;
  readonly workspaceId: string;
  readonly origin: InvestigationReviewInput['extraction']['target']['origin'];
  readonly inventoryDigest: string | null;
  readonly sourceScopeDigest: string | null;
  readonly structuralSnapshotId: Snapshot['snapshotId'];
  readonly candidateSnapshotId: Snapshot['snapshotId'];
  readonly findingsDigest: string | null;
  readonly bindingDigest: string | null;
  readonly findings: readonly ReviewedFinding[];
  readonly transitions: SemanticBindingResult['transitionDispositions'];
  readonly paths: readonly ReviewedPath[];
};

/** Reconciles staged paths with recorded compiler modules and checked source citations. */
export class InvestigationCoverage {
  private constructor() {}

  public static review(input: InvestigationReviewInput): InvestigationReview {
    const { extraction, structure, records, scope, binding } = input;
    const revision = records.get(structure.sourceRevisionId);
    if (
      revision?.kind !== RecordKinds.SourceRevision ||
      revision.repositoryIdentifier !== extraction.target.origin.repository ||
      revision.revisionIdentifier !== extraction.target.origin.revision
    )
      throw new TypeError('Coverage review does not match the pinned source revision');
    const paths = new Map<string, CheckedPath>(
      scope.included.map(({ path, sha256 }) => [
        path,
        { sha256, bound: new Set(), withheld: new Set() },
      ]),
    );
    const checkedPath = (id: RecordId<typeof RecordKinds.SourceSpan>): CheckedPath | undefined => {
      const span = records.get(id);
      if (span?.kind !== RecordKinds.SourceSpan || span.revisionId !== structure.sourceRevisionId)
        return undefined;
      const path = paths.get(span.path);
      return path?.sha256 === span.fileSha256 ? path : undefined;
    };
    for (const record of structure.records) {
      if (record.kind !== RecordKinds.SourceModule) continue;
      for (const evidenceId of record.evidenceIds) {
        const path = checkedPath(evidenceId);
        if (path !== undefined) path.compiler = { moduleId: record.id, evidenceId };
      }
    }

    const citations = (
      status: 'bound' | 'withheld' | 'unexamined',
      evidence: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    ): readonly RecordId<typeof RecordKinds.SourceSpan>[] => {
      if (status === 'unexamined') return [];
      return evidence.filter((id) => {
        const path = checkedPath(id);
        if (path === undefined) return false;
        path[status].add(id);
        return true;
      });
    };
    const findings =
      binding?.dispositions.map((entry) => {
        const evidence = binding.findingEvidence.get(entry.id);
        return {
          ...entry,
          evidenceIds: citations(entry.status, evidence?.evidenceIds ?? []),
          limitations: (evidence?.limitations ?? []).map(({ reason, evidenceIds }) => ({
            reason,
            evidenceIds: citations('withheld', evidenceIds),
          })),
        };
      }) ?? [];
    const transitions =
      binding?.transitionDispositions.map((entry) => ({
        ...entry,
        evidenceIds: citations(entry.status, entry.evidenceIds),
      })) ?? [];

    return {
      version: 'narys-investigation-review/v1',
      runId: extraction.target.runId,
      workspaceId: extraction.target.workspaceId,
      origin: extraction.target.origin,
      inventoryDigest: extraction.artifacts.inventory ?? null,
      sourceScopeDigest: input.sourceScopeDigest ?? null,
      structuralSnapshotId: structure.snapshotId,
      candidateSnapshotId: input.candidateId,
      findingsDigest: input.findingsDigest ?? null,
      bindingDigest: input.bindingDigest ?? null,
      findings,
      transitions,
      paths: scope.included.map((file) => {
        const checks = paths.get(file.path);
        const boundEvidenceIds = [...(checks?.bound ?? [])].sort();
        const withheldEvidenceIds = [...(checks?.withheld ?? [])].sort();
        return {
          ...file,
          compiler:
            checks?.compiler === undefined
              ? { status: 'unexamined', reason: 'no-structural-module' }
              : { status: 'recorded', ...checks.compiler },
          semantic:
            boundEvidenceIds.length + withheldEvidenceIds.length > 0
              ? { status: 'checked-citations', boundEvidenceIds, withheldEvidenceIds }
              : {
                  status: 'unexamined',
                  reason: input.limitationCode ?? 'no-verified-finding-citation',
                },
        };
      }),
    } as const;
  }
}
