import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MemberEntry, MemberPage, ProjectionRequest } from '../contract/generated/model';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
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
  constructor(private readonly context?: ProjectionPagingContext) {}

  /** Bounds the coverage summary while keeping the remaining gap IDs available for disclosure. */
  static coverageGaps<Id extends string>(ids: readonly Id[]) {
    return {
      shown: ids.slice(0, wireCoverageGapCount),
      omitted: ids.slice(wireCoverageGapCount),
    };
  }

  page(scopeId: string, request: ProjectionRequest, members: readonly MemberEntry[]): MemberPage {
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

  private issue(recordId: string, binding: string): string {
    return recordId + '.' + this.sign(recordId, binding).toString('base64url');
  }

  private verify(cursor: string, binding: string): string {
    const [, recordId, signature] =
      /^(urn:narys:sir:record:[a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/.exec(cursor) ?? [];
    if (recordId === undefined || signature === undefined)
      throw new ProjectionScopeError('Invalid projection cursor');
    const decoded = Buffer.from(signature, 'base64url');
    if (
      decoded.toString('base64url') !== signature ||
      !timingSafeEqual(decoded, this.sign(recordId, binding))
    ) {
      throw new ProjectionScopeError('Projection cursor does not belong to this request');
    }
    return recordId;
  }

  private sign(recordId: string, binding: string): Buffer {
    if (this.context === undefined)
      throw new ProjectionScopeError('Projection paging is unavailable');
    return createHmac('sha256', this.context.cursorSecret)
      .update(
        CanonicalIdentity.serialize(
          ['narys-projection-member-cursor-v1', this.context.workspaceId, binding, recordId],
          'preserve',
        ),
      )
      .digest();
  }
}
