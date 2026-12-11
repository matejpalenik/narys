import type {
  RecordId,
  RecordKind,
  Record_SourceRevision,
  Record_SourceSpan,
  Snapshot,
} from '@narys/semantic-model';
import { CanonicalIdentity } from './canonical-identity';
import {
  EvidenceIssue,
  EvidenceRevisions,
  EvidenceVerificationError,
  PinnedEvidence,
  type PinnedSourceReader,
  type RetainedSourceExcerpt,
} from './source-evidence';

const publishedClaims: ReadonlySet<RecordKind> = new Set([
  'System',
  'Application',
  'Component',
  'DataResource',
  'Operation',
  'Callable',
  'CallSite',
  'GuardCondition',
  'TargetBinding',
  'ControlFlowTransition',
  'WrittenModuleReference',
  'ModuleReferenceResolution',
  'WorkflowDefinition',
  'WorkflowStep',
  'WorkflowTransition',
  'backend.RouteRegistration',
  'frontend.EventHandlerBinding',
  'frontend.OutboundHttpRequest',
  'frontend_backend_bridge.ReceiverAssessment',
  'backend_sql_bridge.WriteClaim',
]);

/** Source excerpts selected from published semantic claims and checked against the acquired file. */
export interface StagedSourceExcerpt extends RetainedSourceExcerpt {
  readonly spanId: RecordId<'SourceSpan'>;
  readonly revisionId: RecordId<'SourceRevision'>;
}

/** Captures the pinned evidence that will be committed with one exact production snapshot. */
export class RetainedSourceEvidence {
  readonly #excerpts: readonly StagedSourceExcerpt[];

  private constructor(
    readonly snapshotId: Snapshot['snapshotId'],
    excerpts: readonly StagedSourceExcerpt[],
  ) {
    this.#excerpts = excerpts;
  }

  public entries(): readonly StagedSourceExcerpt[] {
    return this.#excerpts;
  }

  public static capture(snapshot: Snapshot, source: PinnedSourceReader): RetainedSourceEvidence {
    const revisions = new Map<RecordId, Record_SourceRevision>();
    const spans = new Map<RecordId, Record_SourceSpan>();
    const claims = new Set<RecordId>();
    const cited = new Set<RecordId<'SourceSpan'>>();
    for (const record of snapshot.records) {
      if (record.kind === 'SourceRevision') revisions.set(record.id, record);
      if (record.kind === 'SourceSpan') spans.set(record.id, record);
      if (!publishedClaims.has(record.kind)) continue;
      claims.add(record.id);
      for (const id of record.evidenceIds) cited.add(id);
    }
    for (const { subjectId, supports } of snapshot.provenance.facts)
      if (claims.has(subjectId))
        for (const { evidenceIds } of supports) for (const id of evidenceIds) cited.add(id);
    for (const { supports } of snapshot.provenance.associations)
      for (const { evidenceIds } of supports) for (const id of evidenceIds) cited.add(id);
    const origins = new Map(
      [...revisions].map(([id, revision]) => [
        id,
        {
          repository: revision.repositoryIdentifier,
          revision: revision.revisionIdentifier,
        },
      ]),
    );
    const primary = origins.get(snapshot.sourceRevisionId);
    if (primary === undefined)
      throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
    const dependencies = [...origins].flatMap(([id, origin]) =>
      id === snapshot.sourceRevisionId ? [] : [origin],
    );
    const pinned = new PinnedEvidence(EvidenceRevisions.create(primary, dependencies), source);
    const excerpts = [...cited].sort().map((spanId) => {
      const span = spans.get(spanId);
      if (span === undefined) throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
      const origin = origins.get(span.revisionId);
      if (origin === undefined)
        throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
      const bytes = new TextEncoder().encode(pinned.verify(origin, span));
      return {
        spanId,
        revisionId: span.revisionId,
        origin,
        span,
        bytes,
        excerptSha256: CanonicalIdentity.sha256(bytes),
      };
    });
    return new RetainedSourceEvidence(snapshot.snapshotId, excerpts);
  }
}
