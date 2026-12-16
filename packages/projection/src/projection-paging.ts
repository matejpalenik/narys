import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MemberEntry, MemberPage, ProjectionRequest } from '../contract/generated/model';
import type { Coverage } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { ProjectionKeys } from './projection-keys';
import { ProjectionScopeError } from './projection-navigation';

export interface ProjectionPagingContext {
  readonly workspaceId: string;
  readonly cursorSecret: string;
}

// The approved MemberPage schema allows up to 256 entries.
const wirePageSize = 256;
// CoverageEntry is shared by the scene and inspector contracts.
const wireCoverageGapCount = 128;

/** Issues and verifies keyset cursors for one authorized workspace and projection request. */
export class ProjectionPaging {
  readonly #context: ProjectionPagingContext | undefined;

  public constructor(context?: ProjectionPagingContext) {
    this.#context = context;
  }

  /** Builds a stable coverage entry and keeps remaining gap IDs available for disclosure. */
  public static coverageEntry<SubjectId extends string, GapId extends string>({
    analysis,
    gapIds,
    status,
    subjectId,
  }: Pick<Coverage, 'analysis' | 'status'> & {
    readonly subjectId: SubjectId;
    readonly gapIds: readonly GapId[];
  }): {
    readonly entry: Pick<Coverage, 'analysis' | 'status'> & {
      readonly subjectId: SubjectId;
      readonly gapIds: GapId[];
    };
    readonly omitted: GapId[];
  } {
    const ordered = gapIds.toSorted();
    return {
      entry: { analysis, gapIds: ordered.slice(0, wireCoverageGapCount), status, subjectId },
      omitted: ordered.slice(wireCoverageGapCount),
    };
  }

  /** Orders coverage by canonical subject and analysis. */
  public static compareCoverage(
    this: void,
    a: { readonly subjectId: string; readonly analysis: string },
    b: { readonly subjectId: string; readonly analysis: string },
  ): number {
    const left = `${a.subjectId}:${a.analysis}`;
    const right = `${b.subjectId}:${b.analysis}`;
    return left < right ? -1 : left > right ? 1 : 0;
  }

  public page(
    scopeId: string,
    request: Pick<ProjectionRequest, 'detail' | 'mode' | 'budget' | 'expandedNodeIds' | 'cursor'>,
    members: readonly MemberEntry[],
  ): MemberPage {
    const { cursor, ...unpinnedPage } = request;
    const binding = ProjectionKeys.scene(scopeId, unpinnedPage);
    let offset = 0;
    if (cursor !== undefined) {
      const after = this.verify(cursor, binding);
      const index = members.findIndex(({ recordId }) => recordId === after);
      if (index < 0 || index === members.length - 1)
        throw new ProjectionScopeError('Projection cursor has no continuation');
      offset = index + 1;
    }
    const entries = members.slice(offset, offset + wirePageSize);
    const boundary = entries.at(-1);
    const nextCursor =
      boundary !== undefined && offset + entries.length < members.length
        ? this.issue(boundary.recordId, binding)
        : undefined;
    return {
      entries,
      totalKnown: members.length,
      ...(nextCursor === undefined ? {} : { nextCursor }),
    };
  }

  public issue(recordId: string, binding: string): string {
    return recordId + '.' + this.#sign(recordId, binding).toString('base64url');
  }

  public verify(cursor: string, binding: string): string {
    const [, recordId, signature] =
      /^(urn:narys:sir:record:[a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/.exec(cursor) ?? [];
    if (recordId === undefined || signature === undefined)
      throw new ProjectionScopeError('Invalid projection cursor');
    const decoded = Buffer.from(signature, 'base64url');
    if (
      decoded.toString('base64url') !== signature ||
      !timingSafeEqual(decoded, this.#sign(recordId, binding))
    ) {
      throw new ProjectionScopeError('Projection cursor does not belong to this request');
    }
    return recordId;
  }

  #sign(recordId: string, binding: string): Buffer {
    if (this.#context === undefined)
      throw new ProjectionScopeError('Projection paging is unavailable');
    return createHmac('sha256', this.#context.cursorSecret)
      .update(
        CanonicalIdentity.serialize(
          ['narys-projection-member-cursor-v1', this.#context.workspaceId, binding, recordId],
          'preserve',
        ),
      )
      .digest();
  }
}
