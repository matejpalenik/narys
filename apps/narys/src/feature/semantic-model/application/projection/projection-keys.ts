import type {
  ProjectionRequest,
  RelationContribution,
  RelationEdge,
  Scope,
} from '../../../../../../../docs/design/projection/contract/generated/model';
import { CanonicalIdentity } from '../../domain/canonical-identity';

/** Allocates the versioned projection identities independently of labels or presentation. */
export class ProjectionKeys {
  private constructor() {}

  /** Scope identity includes route semantics and excludes an evidence-only change to its witnesses. */
  static scope(scope: Scope): string {
    const context =
      scope.context.kind === 'selected'
        ? { kind: 'selected', ids: [...scope.context.ids].sort() }
        : scope.context;
    const route = scope.route.map(({ kind, fromId, toId }) => ({ kind, fromId, toId }));
    return this.key('scope', { ...scope, context, route });
  }

  /** Scene identity includes presentation selection parameters while preserving stable placements. */
  static scene(scopeId: string, request: ProjectionRequest): string {
    return this.key('scene', [
      scopeId,
      request.detail,
      request.mode,
      request.budget,
      [...request.expandedNodeIds].sort(),
      request.cursor ?? null,
    ]);
  }

  /** Creates a typed visual identity from the approved ordered tuple or descriptor. */
  static key(kind: 'scope' | 'scene' | 'node' | 'port' | 'edge', basis: unknown): string {
    return `${kind}:${CanonicalIdentity.sha256(CanonicalIdentity.serialize(basis, 'preserve'))}`;
  }

  /** Keeps distinct contributions and qualifiers even when they share visible endpoints. */
  static relation(scopeId: string, edge: Omit<RelationEdge, 'id'>): string {
    const meanings = edge.contributions.map((contribution) => this.contribution(contribution));
    return this.key('edge', [
      scopeId,
      edge.family,
      edge.derivation,
      edge.sourceNodeId,
      edge.targetNodeId,
      meanings.sort(),
    ]);
  }

  private static contribution(contribution: RelationContribution): string {
    const { sourceId, targetId, scopeRelation, modality, witness, contextIds, qualifierIds } =
      contribution;
    const meaning =
      witness.kind === 'binding'
        ? {
            kind: witness.kind,
            callSiteId: witness.callSiteId,
            writtenReferenceId: witness.writtenReferenceId,
            level: witness.level,
          }
        : witness;
    return CanonicalIdentity.serialize(
      {
        sourceId,
        targetId,
        scopeRelation,
        modality,
        witness: meaning,
        contextIds: [...contextIds].sort(),
        qualifierIds: [...qualifierIds].sort(),
      },
      'preserve',
    );
  }
}
