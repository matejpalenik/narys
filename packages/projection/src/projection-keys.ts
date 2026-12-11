import type {
  ProjectionRequest,
  RelationContribution,
  RelationEdge,
  RouteStep,
  Scope,
} from '../contract/generated/model';
import type { ScopedProjectionScope } from '../contract/scoped/model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

/** Allocates the versioned projection identities independently of labels or presentation. */
export class ProjectionKeys {
  private constructor() {}

  /** Scope identity includes route semantics and excludes an evidence-only change to its witnesses. */
  public static scope(scope: Scope | ScopedProjectionScope): string {
    const context =
      scope.context.kind === 'selected'
        ? { kind: 'selected', ids: [...scope.context.ids].sort() }
        : scope.context;
    const route = scope.route.map(({ kind, fromId, toId }) => ({ kind, fromId, toId }));
    return this.key('scope', { ...scope, context, route });
  }

  /** Identifies an architecture occurrence by its ordered membership path within the scope. */
  public static placement(scopeId: string, recordId: string, route: readonly RouteStep[]): string {
    return this.key('node', [
      scopeId,
      'primary',
      recordId,
      route.map(({ kind, fromId, toId }) => [kind, fromId, toId]),
    ]);
  }

  /** Scene identity includes presentation selection parameters while preserving stable placements. */
  public static scene(
    scopeId: string,
    request: Pick<ProjectionRequest, 'detail' | 'mode' | 'budget' | 'expandedNodeIds' | 'cursor'>,
  ): string {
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
  public static key(kind: 'scope' | 'scene' | 'node' | 'port' | 'edge', basis: unknown): string {
    return `${kind}:${CanonicalIdentity.sha256(CanonicalIdentity.serialize(basis, 'preserve'))}`;
  }

  /** Keeps distinct contributions and qualifiers even when they share visible endpoints. */
  public static relation(scopeId: string, edge: Omit<RelationEdge, 'id'>): string {
    const meanings = edge.contributions.map((contribution) =>
      ProjectionKeys.#contribution(contribution),
    );
    return this.key('edge', [
      scopeId,
      edge.family,
      edge.derivation,
      edge.sourceNodeId,
      edge.targetNodeId,
      meanings.sort(),
    ]);
  }

  /** Binds one contribution identity to its exact scoped edge. */
  public static interaction(edgeId: string, contribution: RelationContribution): string {
    return (
      'contribution:' +
      CanonicalIdentity.sha256(
        CanonicalIdentity.tuple([edgeId, ProjectionKeys.#contribution(contribution)]),
      )
    );
  }

  static #contribution(contribution: RelationContribution): string {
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
