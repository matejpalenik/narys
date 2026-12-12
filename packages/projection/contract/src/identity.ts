import { createHash } from 'node:crypto';
import type {
  Scope,
  ProjectionRequest,
  ScopeId,
  SceneId,
  NodeId,
  PortId,
  EdgeId,
  RelationEdge,
  RelationContribution,
} from '../generated/model.ts';

/** Deterministic reference identity. Never includes label, geometry or evidence supports. */
export class ProjectionIdentity {
  public static compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  public static canonical(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'boolean')
      return JSON.stringify(value);
    if (typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((v) => this.canonical(v)).join(',')}]`;
    if (typeof value === 'object' && value !== null) {
      const entries = Object.entries(value).sort(([a], [b]) => this.compare(a, b));
      return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${this.canonical(v)}`).join(',')}}`;
    }
    throw new Error('Unsupported identity value');
  }
  public static digest(value: unknown): string {
    return createHash('sha256').update(this.canonical(value)).digest('hex');
  }
  public static scope(scope: Scope): ScopeId {
    const context =
      scope.context.kind === 'selected'
        ? { kind: 'selected', ids: [...scope.context.ids].sort(this.compare) }
        : scope.context;
    const route = scope.route.map((s) => ({ kind: s.kind, fromId: s.fromId, toId: s.toId })); // Support IDs establish the route, not its identity.
    return `scope:${this.digest({ ...scope, context, route })}`;
  }
  public static scene(request: ProjectionRequest): SceneId {
    return `scene:${this.digest([this.scope(request.scope), request.detail, request.mode, request.budget, [...request.expandedNodeIds].sort(this.compare), request.cursor ?? null])}`;
  }
  public static primary(scope: ScopeId, recordId: string): NodeId {
    return `node:${this.digest([scope, 'primary', recordId])}`;
  }
  public static alias(scope: ScopeId, recordId: string, reason: string): NodeId {
    return `node:${this.digest([scope, 'alias', recordId, reason])}`;
  }
  public static port(
    scope: ScopeId,
    node: NodeId,
    endpoint: string,
    direction: string,
    transition: string,
  ): PortId {
    return `port:${this.digest([scope, node, endpoint, direction, transition])}`;
  }
  public static flow(scope: ScopeId, transition: string, source: PortId, target: PortId): EdgeId {
    return `edge:${this.digest([scope, 'flow', transition, source, target])}`;
  }
  static #contribution(c: RelationContribution): string {
    const w = c.witness;
    const semanticWitness =
      w.kind === 'association'
        ? { kind: w.kind, associationKind: w.associationKind, associationId: w.associationId }
        : w.kind === 'binding'
          ? {
              kind: w.kind,
              callSiteId: w.callSiteId,
              writtenReferenceId: w.writtenReferenceId,
              level: w.level,
            }
          : { kind: w.kind, recordKind: w.recordKind, recordId: w.recordId };
    const { supportBases: _supportBases, ...meaning } = c;
    return this.canonical({
      ...meaning,
      witness: semanticWitness,
      contextIds: [...c.contextIds].sort(this.compare),
      qualifierIds: [...c.qualifierIds].sort(this.compare),
    });
  }
  public static relation(scope: ScopeId, e: Omit<RelationEdge, 'id'>): EdgeId {
    return `edge:${this.digest([scope, e.family, e.derivation, e.sourceNodeId, e.targetNodeId, e.contributions.map((c) => ProjectionIdentity.#contribution(c)).sort(this.compare)])}`;
  }
}
