import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
/** Read-only reference for exact flow cuts and core relationship candidates.
 * This is not an admission gate, a path-feasibility solver or a production projector.
 */
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import type { Snapshot, SirRecord, Record_ControlFlowTransition } from '@narys/semantic-model';

type Transition = Record_ControlFlowTransition;
export type Registry = Readonly<{
  version: string;
  sirSchemaVersion: string;
  sourcePins: Readonly<Record<string, string>>;
  recordKinds: Readonly<Record<string, { disposition: string; rule: string }>>;
  associations: Readonly<
    Record<
      string,
      {
        disposition: string;
        family: string;
        ontologyIri: string;
        sourceIdKinds: readonly string[];
        targetIdKinds: readonly string[];
      }
    >
  >;
}>;
export type Placement = Readonly<{
  key: string;
  roots: readonly string[];
  mode: 'exact' | 'collapsed';
}>;
export type Budget = Readonly<{ maxNodes: number; maxEdges: number }>;
type ScopeRelation = 'internal' | 'incoming' | 'outgoing';
type EndpointReason = 'visible' | 'collapsed' | 'unrepresented-in-scope' | 'outside-scope';
export type Port = Readonly<{
  id: string;
  nodeId: string;
  endpointId: string;
  direction: 'in' | 'out';
  reason: EndpointReason;
  transitionId: string;
}>;
export type FlowEdge = Readonly<{
  id: string;
  family: 'control-flow';
  derivation: 'direct';
  scopeRelation: ScopeRelation;
  source: Port;
  target: Port;
  transition: Transition;
}>;
export type FlowResult = Readonly<{
  kind: 'graph' | 'list-fallback';
  scopeId: string;
  placementCount: number;
  aliasCount: number;
  requiredEdgeCount: number;
  incidentIds: readonly string[];
  hiddenInternalIds: readonly string[];
  omittedEdgeIds: readonly string[];
  edges: readonly FlowEdge[];
  /** A collapsed region is opaque. No traversal relation is inferred between its ports. */
  internalReachability: 'not-projected';
}>;
export type RelationCandidate = Readonly<{
  family: 'dependency' | 'capability' | 'implementation' | 'invocation';
  predicate: string;
  sourceId: string;
  targetId: string;
  qualification: 'static-relation' | 'declared-target' | 'possible-implementation';
  supportIds: readonly string[];
}>;
export type InvocationResult = Readonly<{
  candidates: readonly RelationCandidate[];
  status: 'unresolved' | 'declared-only' | 'implementation-candidates';
  writtenReferenceId: string;
}>;

export class RelationshipReference {
  public static readonly policy: 'relationships/0.1.0-draft.1' = 'relationships/0.1.0-draft.1';
  readonly #snapshot: Snapshot;
  readonly #registry: Registry;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #children: Map<string, string[]> = new Map<string, string[]>();
  readonly #flows: readonly Transition[];
  public constructor(snapshot: Snapshot, registry: Registry) {
    assert.equal(snapshot.schemaVersion, registry.sirSchemaVersion);
    // Never use the union of incompatible contextual findings as if it were one graph.
    assert.equal(snapshot.contexts.length, 0, 'contextual filtering is required');
    assert(
      !snapshot.records.some((r) => r.contextId !== undefined),
      'context-qualified record requires filtering',
    );
    assert(
      !snapshot.provenance.facts.some((f) =>
        f.supports.some((s) => 'contextId' in s && s.contextId !== undefined),
      ),
      'context-qualified support requires filtering',
    );
    this.#snapshot = CanonicalIdentity.freeze(structuredClone(snapshot));
    this.#registry = CanonicalIdentity.freeze(structuredClone(registry));
    this.#records = new Map(this.#snapshot.records.map((r) => [r.id, r]));
    assert.equal(this.#records.size, snapshot.records.length, 'duplicate records');
    for (const r of this.#snapshot.records) {
      assert(registry.recordKinds[r.kind], `unregistered record ${r.kind}`);
      if ('placement' in r && r.placement?.kind === 'child')
        this.#addChild(r.placement.parentId, r.id);
      if (r.kind === 'ControlPoint') this.#addChild(r.regionId, r.id);
    }
    this.#flows = this.#snapshot.records
      .filter((r): r is Transition => r.kind === 'ControlFlowTransition')
      .sort((a, b) => RelationshipReference.compare(a.id, b.id));
    for (const t of this.#flows) {
      const a = this.record(t.sourceId),
        b = this.record(t.targetId);
      assert(
        'ownerId' in a && 'ownerId' in b && a.ownerId === t.ownerId && b.ownerId === t.ownerId,
        'flow owner mismatch',
      );
    }
  }
  public static compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  public static hash(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
  #addChild(parent: string, child: string): void {
    const list = this.#children.get(parent) ?? [];
    list.push(child);
    this.#children.set(parent, list);
  }
  public record(id: string): SirRecord {
    const r = this.#records.get(id);
    assert(r, `unknown record ${id}`);
    return r;
  }
  #isOccurrence(r: SirRecord): boolean {
    return r.kind === 'ControlPoint' || ('placement' in r && r.placement !== undefined);
  }
  #closure(roots: readonly string[]): Set<string> {
    const visited = new Set<string>(),
      active = new Set<string>();
    const visit = (id: string): void => {
      assert(!active.has(id), 'cyclic behavior membership');
      if (visited.has(id)) return;
      assert(
        this.#isOccurrence(this.record(id)),
        'scope root must be placed behavior or control point',
      );
      visited.add(id);
      active.add(id);
      for (const child of this.#children.get(id) ?? []) visit(child);
      active.delete(id);
    };
    for (const root of roots) visit(root);
    return visited;
  }
  /** Preserves the raw cut and maps each original crossing to an exact port.
   * Does not synthesize transitive flow, infer internal reachability, or validate admission.
   */
  public projectFlow(
    scopeRoots: readonly string[],
    placements: readonly Placement[],
    budget: Budget,
  ): FlowResult {
    assert(scopeRoots.length > 0, 'empty execution scope');
    assert(
      Number.isSafeInteger(budget.maxNodes) &&
        budget.maxNodes > 0 &&
        Number.isSafeInteger(budget.maxEdges) &&
        budget.maxEdges >= 0,
      'invalid budget',
    );
    const scopeId = RelationshipReference.hash([
      this.#snapshot.snapshotId,
      this.#registry.version,
      RelationshipReference.policy,
      [...new Set(scopeRoots)].sort(RelationshipReference.compare),
    ]);
    const inside = this.#closure(scopeRoots);
    const represented = new Map<string, { nodeId: string; mode: Placement['mode'] }>();
    const keys = new Set<string>();
    for (const p of placements) {
      assert(p.key.length > 0 && !keys.has(p.key), 'duplicate placement key');
      keys.add(p.key);
      assert(
        p.roots.length === 1,
        'reference supports one canonical occurrence per placement; summary safety not implemented',
      );
      const members = p.mode === 'exact' ? new Set(p.roots) : this.#closure(p.roots);
      const nodeId = RelationshipReference.hash([scopeId, 'placement', p.roots[0], p.key]);
      for (const id of members) {
        assert(inside.has(id), 'placement outside scope');
        assert(!represented.has(id), 'overlapping primary placements');
        represented.set(id, { nodeId, mode: p.mode });
      }
    }
    const aliasIds = new Set<string>();
    const port = (t: Transition, direction: Port['direction']): Port => {
      const endpointId = direction === 'out' ? t.sourceId : t.targetId;
      const rep = represented.get(endpointId);
      const reason: EndpointReason = rep
        ? rep.mode === 'exact'
          ? 'visible'
          : 'collapsed'
        : inside.has(endpointId)
          ? 'unrepresented-in-scope'
          : 'outside-scope';
      const nodeId =
        rep?.nodeId ?? RelationshipReference.hash([scopeId, 'alias', endpointId, reason]);
      if (!rep) aliasIds.add(nodeId);
      return {
        id: RelationshipReference.hash([scopeId, nodeId, endpointId, direction, t.id]),
        nodeId,
        endpointId,
        direction,
        reason,
        transitionId: t.id,
      };
    };
    const incident = this.#flows.filter((t) => inside.has(t.sourceId) || inside.has(t.targetId));
    const hiddenInternalIds: string[] = [];
    const edges: FlowEdge[] = [];
    for (const t of incident) {
      const a = represented.get(t.sourceId),
        b = represented.get(t.targetId);
      if (a && b && a.nodeId === b.nodeId && a.mode === 'collapsed') {
        hiddenInternalIds.push(t.id);
        continue;
      }
      // Omitted internal endpoints are distinct from outside-scope endpoints, not silently deleted.
      const source = port(t, 'out'),
        target = port(t, 'in');
      const scopeRelation: ScopeRelation = !inside.has(t.sourceId)
        ? 'incoming'
        : !inside.has(t.targetId)
          ? 'outgoing'
          : 'internal';
      edges.push({
        id: RelationshipReference.hash([scopeId, t.id, source.id, target.id]),
        family: 'control-flow',
        derivation: 'direct',
        scopeRelation,
        source,
        target,
        transition: t,
      });
    }
    const fallback =
      placements.length + aliasIds.size > budget.maxNodes || edges.length > budget.maxEdges;
    return {
      kind: fallback ? 'list-fallback' : 'graph',
      scopeId,
      placementCount: placements.length,
      aliasCount: aliasIds.size,
      requiredEdgeCount: edges.length,
      incidentIds: incident.map((t) => t.id),
      hiddenInternalIds,
      omittedEdgeIds: fallback ? edges.map((e) => e.transition.id) : [],
      edges: fallback ? [] : edges,
      internalReachability: 'not-projected',
    };
  }
  /** Only the three approved core binary edge candidates are enabled here.
   * Specialist candidate recipes require their own context and source-status checks.
   */
  public coreAssociations(): readonly RelationCandidate[] {
    const enabled = {
      DependsOn: 'dependency',
      ExposesOperation: 'capability',
      ImplementedBy: 'implementation',
    } as const;
    const output: RelationCandidate[] = [];
    for (const a of this.#snapshot.associations) {
      const rule = this.#registry.associations[a.kind];
      assert(rule, `unregistered association ${a.kind}`);
      if (a.kind !== 'DependsOn' && a.kind !== 'ExposesOperation' && a.kind !== 'ImplementedBy')
        continue;
      const family = enabled[a.kind];
      assert.equal(rule.disposition, 'edge-candidate');
      assert.equal(rule.family, family);
      assert(
        rule.sourceIdKinds.includes(this.record(a.sourceId).kind) &&
          rule.targetIdKinds.includes(this.record(a.targetId).kind),
        'invalid association endpoints',
      );
      output.push({
        family,
        predicate: a.kind,
        sourceId: a.sourceId,
        targetId: a.targetId,
        qualification: 'static-relation',
        supportIds: [a.id],
      });
    }
    return output.sort((a, b) => RelationshipReference.compare(a.supportIds[0]!, b.supportIds[0]!));
  }
  public invocation(callId: string): InvocationResult {
    const call = this.record(callId);
    assert(call.kind === 'CallSite', 'not a call site');
    assert.equal(this.record(call.targetReferenceId).kind, 'WrittenCallTargetReference');
    const candidates: RelationCandidate[] = [];
    const grouped = new Map<
      string,
      {
        targetId: string;
        qualification: 'declared-target' | 'possible-implementation';
        ids: Set<string>;
      }
    >();
    for (const id of call.applicableBindingIds) {
      const binding = this.record(id);
      assert(binding.kind === 'TargetBinding', 'not a target binding');
      assert.equal(
        binding.referenceId,
        call.targetReferenceId,
        'binding belongs to another written reference',
      );
      assert.equal(this.record(binding.callableId).kind, 'Callable', 'not a callable');
      const qualification =
        binding.bindingLevel === 'declared' ? 'declared-target' : 'possible-implementation';
      const key = RelationshipReference.hash([binding.callableId, qualification]);
      const group = grouped.get(key) ?? {
        targetId: binding.callableId,
        qualification,
        ids: new Set([call.id, call.targetReferenceId]),
      };
      group.ids.add(binding.id);
      grouped.set(key, group);
    }
    for (const g of grouped.values())
      candidates.push({
        family: 'invocation',
        predicate: 'TargetBinding',
        sourceId: call.id,
        targetId: g.targetId,
        qualification: g.qualification,
        supportIds: [...g.ids].sort(RelationshipReference.compare),
      });
    candidates.sort((a, b) =>
      RelationshipReference.compare(
        a.qualification + ':' + a.targetId,
        b.qualification + ':' + b.targetId,
      ),
    );
    return {
      candidates,
      status: candidates.some((c) => c.qualification === 'possible-implementation')
        ? 'implementation-candidates'
        : candidates.length
          ? 'declared-only'
          : 'unresolved',
      writtenReferenceId: call.targetReferenceId,
    };
  }
}
