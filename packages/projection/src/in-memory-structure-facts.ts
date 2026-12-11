import type { Association, Context, RecordId, SirRecord } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  StructureReadError,
  type SqlWriteLookup,
  type StructureAssociationLookup,
  type StructureFactsReader,
  type StructureProvenanceLookup,
  type StructureReadControl,
  type StructureReadSnapshot,
  type StructureTargetPage,
} from './structural-projection-read';

type Provenance = ReadableSirSnapshot['provenance'];
type IndexedAssociations = Map<RecordId, Map<Association['kind'], Association[]>>;

/** Provides indexed reads over one already-validated canonical fixture or admitted snapshot. */
export class InMemoryStructureFacts implements StructureFactsReader {
  readonly snapshot: StructureReadSnapshot;
  readonly contextless: boolean;
  private readonly contextsById = new Map<string, Context>();
  private readonly byId = new Map<RecordId, SirRecord>();
  private readonly outgoing: IndexedAssociations = new Map();
  private readonly incoming: IndexedAssociations = new Map();
  private readonly associationsById = new Map<Association['id'], Association>();
  private readonly rolesBySubject = new Map<RecordId, SirRecord[]>();
  private readonly rootsByOwner = new Map<RecordId, SirRecord[]>();
  private readonly callsByCaller = new Map<RecordId, SirRecord[]>();
  private readonly referencesByModule = new Map<RecordId, SirRecord[]>();
  private readonly resolutionsByReference = new Map<RecordId, SirRecord[]>();
  private readonly componentUsesByReference = new Map<RecordId, SirRecord[]>();
  private readonly authHandoffsByOperation = new Map<RecordId, SirRecord[]>();
  private readonly sqlWriteReferences: Record<SqlWriteLookup, Map<RecordId, SirRecord[]>> = {
    'claims-by-handoff': new Map(),
    'claims-by-effect': new Map(),
    'effects-by-target-reference': new Map(),
    'target-references-by-table': new Map(),
    'paths-by-continuation': new Map(),
  };
  private readonly definitions: SirRecord[] = [];
  private readonly modules: SirRecord[] = [];
  private readonly byWorkflow = new Map<RecordId, SirRecord[]>();
  private readonly outboundByCall = new Map<RecordId, SirRecord[]>();
  private readonly assessmentsByRequest = new Map<RecordId, SirRecord[]>();
  private readonly ownersByGuard = new Map<RecordId, SirRecord[]>();
  private readonly childrenByRegion = new Map<RecordId, SirRecord[]>();
  private readonly transitionsByEndpoint = new Map<RecordId, SirRecord[]>();
  private readonly coverageBySubject = new Map<
    RecordId,
    ReadableSirSnapshot['coverage'][number][]
  >();
  private readonly factsBySubject = new Map<RecordId, Provenance['facts'][number][]>();
  private readonly associationSupport = new Map<
    Association['id'],
    Provenance['associations'][number]
  >();
  private readonly runs = new Map<string, Provenance['runs'][number]>();

  constructor(
    input: ReadableSirSnapshot,
    private readonly control: StructureReadControl,
  ) {
    const { snapshotId, schemaVersion, sourceRevisionId } = input;
    this.snapshot = { snapshotId, schemaVersion, sourceRevisionId };
    this.contextless = input.contexts.length === 0;
    for (const context of input.contexts) this.contextsById.set(context.id, context);
    for (const record of input.records) {
      this.byId.set(record.id, record);
      if (record.kind === 'SourceModule') this.modules.push(record);
      if (record.kind === 'SemanticRoleClaim')
        this.append(this.rolesBySubject, record.subjectId, record);
      if (record.kind === 'CallSite' && record.callerId !== undefined)
        this.append(this.callsByCaller, record.callerId, record);
      if (record.kind === 'WrittenModuleReference')
        this.append(this.referencesByModule, record.moduleId, record);
      if (record.kind === 'ModuleReferenceResolution')
        this.append(this.resolutionsByReference, record.referenceId, record);
      if (record.kind === 'nextjs_app_router.ComponentUse') {
        const [reference] = record.extensions?.['nextjs_app_router.componentReference'] ?? [];
        if (reference !== undefined) this.append(this.componentUsesByReference, reference, record);
      }
      if (record.kind === 'auth_backend_bridge.AuthHandoffAssessment') {
        const [operation] = record.extensions?.['auth_backend_bridge.assessedHttpOperation'] ?? [];
        if (operation !== undefined) this.append(this.authHandoffsByOperation, operation, record);
      }
      this.indexSqlWriteReferences(record);
      if (record.kind === 'WorkflowDefinition') this.definitions.push(record);
      if (record.kind === 'WorkflowStep' || record.kind === 'WorkflowTransition')
        this.append(this.byWorkflow, record.workflowId, record);
      if (record.kind === 'frontend.OutboundHttpRequest') {
        const [call] = record.extensions?.['frontend.requestCallSite'] ?? [];
        if (call !== undefined)
          this.append(this.outboundByCall, CanonicalIdentity.decodeRecordId(call), record);
      }
      if (record.kind === 'frontend_backend_bridge.ReceiverAssessment') {
        const [request] = record.extensions?.['frontend_backend_bridge.assessedRequest'] ?? [];
        if (request !== undefined)
          this.append(this.assessmentsByRequest, CanonicalIdentity.decodeRecordId(request), record);
      }
      if ('guardId' in record && record.guardId !== undefined && record.ownerId !== undefined)
        this.append(this.ownersByGuard, record.guardId, record);
      if ('placement' in record && record.placement?.kind === 'child')
        this.append(this.childrenByRegion, record.placement.parentId, record);
      if (record.kind === 'ControlPoint' || record.kind === 'BehaviorGroup')
        this.append(this.childrenByRegion, record.regionId, record);
      if (record.kind === 'ControlFlowTransition') {
        this.append(this.transitionsByEndpoint, record.sourceId, record);
        if (record.targetId !== record.sourceId)
          this.append(this.transitionsByEndpoint, record.targetId, record);
      }
      if (
        'placement' in record &&
        record.placement?.kind === 'root' &&
        record.ownerId !== undefined
      )
        this.append(this.rootsByOwner, record.ownerId, record);
    }
    for (const relation of input.associations) {
      this.associationsById.set(relation.id, relation);
      this.indexRelation(this.outgoing, relation.sourceId, relation);
      this.indexRelation(this.incoming, relation.targetId, relation);
    }
    for (const buckets of this.outgoing.values()) {
      for (const bucket of buckets.values())
        bucket.sort((a, b) => (a.targetId < b.targetId ? -1 : Number(a.targetId > b.targetId)));
    }
    for (const entry of input.coverage) this.append(this.coverageBySubject, entry.subjectId, entry);
    for (const fact of input.provenance.facts)
      this.append(this.factsBySubject, fact.subjectId, fact);
    for (const entry of input.provenance.associations)
      this.associationSupport.set(entry.associationId, entry);
    for (const run of input.provenance.runs) this.runs.set(run.id, run);
  }

  /** Reads the selected context definitions by exact ID. */
  contexts(ids: readonly string[]): readonly Context[] {
    if (ids.length === 0) return [];
    this.control.charge('statements', 1);
    return [...new Set(ids)].flatMap((id) => {
      const context = this.contextsById.get(id);
      return context === undefined ? [] : [this.consume(context)];
    });
  }

  /** Loads records by exact canonical identity. */
  records(ids: readonly RecordId[]): readonly SirRecord[] {
    if (ids.length === 0) return [];
    this.control.charge('statements', 1);
    return [...new Set(ids)].flatMap((id) => {
      const record = this.byId.get(id);
      return record === undefined ? [] : [this.consume(record)];
    });
  }

  sourceModules(): readonly SirRecord[] {
    this.control.charge('statements', 1);
    return this.modules.map((record) => this.consume(record));
  }

  /** Reads the requested canonical association buckets without visiting other endpoints. */
  associations(lookup: StructureAssociationLookup): readonly Association[] {
    if (lookup.endpointIds.length === 0 || lookup.kinds.length === 0) return [];
    this.control.charge('statements', 1);
    if (lookup.oppositeIds !== undefined) {
      const opposite = [...new Set(lookup.oppositeIds)];
      const kinds = [...new Set(lookup.kinds)];
      return [...new Set(lookup.endpointIds)].flatMap((endpoint) =>
        opposite.flatMap((id) =>
          kinds.flatMap((kind) => {
            this.control.charge('items', 1);
            const [source, target] = lookup.direction === 'out' ? [endpoint, id] : [id, endpoint];
            const relation = this.associationsById.get(
              CanonicalIdentity.associationId(kind, source, target),
            );
            return relation === undefined ? [] : [this.consume(relation)];
          }),
        ),
      );
    }
    const index = lookup.direction === 'out' ? this.outgoing : this.incoming;
    const found: Association[] = [];
    for (const endpoint of new Set(lookup.endpointIds)) {
      const relations = index.get(endpoint);
      for (const kind of new Set(lookup.kinds)) {
        for (const relation of relations?.get(kind) ?? []) found.push(this.consume(relation));
      }
    }
    return found;
  }

  /** Advances by bounded keyset lookups within the selected association buckets. */
  orderedTargets(page: StructureTargetPage): readonly RecordId[] {
    this.control.charge('statements', 1);
    const outgoing = this.outgoing.get(page.sourceId);
    const candidates = new Set<RecordId>();
    for (const kind of new Set(page.kinds)) {
      const bucket = outgoing?.get(kind) ?? [];
      const start = this.targetOffset(bucket, page.after);
      for (const { targetId } of bucket.slice(start, start + page.limit)) {
        this.control.charge('items', 1);
        candidates.add(targetId);
      }
    }
    return [...candidates]
      .sort()
      .slice(0, page.limit)
      .map((id) => this.consume(id));
  }

  private targetOffset(bucket: readonly Association[], after: RecordId | undefined): number {
    if (after === undefined) return 0;
    let begin = 0;
    let end = bucket.length;
    while (begin < end) {
      this.control.charge('items', 1);
      const middle = Math.floor((begin + end) / 2);
      const found = bucket[middle];
      if (found === undefined) throw new StructureReadError('unavailable');
      if (found.targetId <= after) begin = middle + 1;
      else end = middle;
    }
    return begin;
  }

  /** Reads the exact semantic roles asserted for the requested subjects. */
  roles(subjects: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.rolesBySubject, subjects);
  }

  /** Reads root placements by their canonical callable owner. */
  callableRoots(owners: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.rootsByOwner, owners);
  }

  /** Reads invocation occurrences for the selected callers. */
  callSites(callers: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.callsByCaller, callers);
  }

  moduleReferences(modules: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.referencesByModule, modules);
  }

  moduleResolutions(references: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.resolutionsByReference, references);
  }

  componentUses(references: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.componentUsesByReference, references);
  }

  authHandoffs(operations: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.authHandoffsByOperation, operations);
  }

  sqlWriteRecords(lookup: SqlWriteLookup, ids: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.sqlWriteReferences[lookup], ids);
  }

  private indexSqlWriteReferences(record: SirRecord): void {
    const index = this.sqlWriteReferences;
    if (record.kind === 'backend_sql_bridge.WriteClaim') {
      const [handoff] = record.extensions?.['backend_sql_bridge.backendHandoff'] ?? [];
      const [effect] = record.extensions?.['backend_sql_bridge.sqlWriteEffect'] ?? [];
      if (handoff !== undefined) this.append(index['claims-by-handoff'], handoff, record);
      if (effect !== undefined) this.append(index['claims-by-effect'], effect, record);
    } else if (record.kind === 'sql_database.StatementEffect') {
      const [target] = record.extensions?.['sql_database.actionTargetReference'] ?? [];
      if (target !== undefined) this.append(index['effects-by-target-reference'], target, record);
    } else if (record.kind === 'sql_database.TargetReference') {
      const [table] = record.extensions?.['sql_database.resolvesTo'] ?? [];
      if (table !== undefined) this.append(index['target-references-by-table'], table, record);
    } else if (record.kind === 'BehaviorPath' && record.nextPathId !== undefined) {
      this.append(index['paths-by-continuation'], record.nextPathId, record);
    }
  }

  workflowDefinitions(): readonly SirRecord[] {
    this.control.charge('statements', 1);
    return this.definitions.map((record) => this.consume(record));
  }

  workflowEntries(workflowIds: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.byWorkflow, workflowIds);
  }

  outboundRequests(calls: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.outboundByCall, calls);
  }

  receiverAssessments(requests: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.assessmentsByRequest, requests);
  }

  guardOwners(guards: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.ownersByGuard, guards);
  }

  /** Reads the complete direct contents of the specified executable regions. */
  executableChildren(parents: readonly RecordId[]): readonly SirRecord[] {
    return this.lookup(this.childrenByRegion, parents);
  }

  /** Reads both endpoint buckets, merging transitions that touch two requested endpoints. */
  transitions(endpoints: readonly RecordId[]): readonly SirRecord[] {
    const records = this.lookup(this.transitionsByEndpoint, endpoints);
    return [...new Map(records.map((record) => [record.id, record])).values()];
  }

  /** Reads all coverage and gaps keyed by an exact subject. */
  coverage(subjects: readonly RecordId[]): ReadableSirSnapshot['coverage'] {
    return this.lookup(this.coverageBySubject, subjects);
  }

  /** Returns canonical assertion support and its exact producing runs. */
  provenance(lookup: StructureProvenanceLookup): Provenance {
    const facts = this.lookup(this.factsBySubject, lookup.subjectIds);
    const associations: Provenance['associations'][number][] = [];
    if (lookup.associationIds.length > 0) this.control.charge('statements', 1);
    for (const id of new Set(lookup.associationIds)) {
      const relation = this.associationSupport.get(id);
      if (relation === undefined) throw new StructureReadError('unavailable');
      associations.push(this.consume(relation));
    }
    const runIds = new Set<string>();
    for (const entry of [...facts, ...associations]) {
      for (const support of entry.supports) {
        this.control.charge('items', 1 + support.evidenceIds.length);
        runIds.add(support.runId);
      }
    }
    if (runIds.size > 0) this.control.charge('statements', 1);
    const runs = [...runIds].sort().map((id) => {
      const run = this.runs.get(id);
      if (run === undefined) throw new StructureReadError('unavailable');
      return this.consume(run);
    });
    return { facts, associations, runs };
  }

  private lookup<Value>(
    map: ReadonlyMap<RecordId, readonly Value[]>,
    ids: readonly RecordId[],
  ): Value[] {
    if (ids.length === 0) return [];
    this.control.charge('statements', 1);
    const found: Value[] = [];
    for (const id of new Set(ids))
      for (const row of map.get(id) ?? []) found.push(this.consume(row));
    return found;
  }

  private consume<Value>(row: Value): Value {
    this.control.charge('rows', 1);
    this.control.charge('bytes', Buffer.byteLength(JSON.stringify(row)));
    return row;
  }

  private indexRelation(index: IndexedAssociations, id: RecordId, relation: Association): void {
    const byKind = index.get(id) ?? new Map<Association['kind'], Association[]>();
    this.append(byKind, relation.kind, relation);
    index.set(id, byKind);
  }

  private append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
    const rows = map.get(key) ?? [];
    rows.push(value);
    map.set(key, rows);
  }
}
