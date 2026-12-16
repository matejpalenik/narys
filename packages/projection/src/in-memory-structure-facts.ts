import type {
  AnalysisRun,
  Association,
  AssociationId,
  AssociationProvenance,
  Context,
  Coverage,
  FactProvenance,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  SourceBindingPolicy,
  type SourceBindingPolicyId,
} from '@narys/semantic-model/domain/source-binding-policy';
import { ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import {
  StructureReadError,
  type SqlWriteLookup,
  type StructureAssociationLookup,
  type StructureFactsReader,
  type StructureProvenanceLookup,
  type StructureReadControl,
  type StructureReadSnapshot,
  type StructureRecordPage,
  type StructureReferencePage,
  boundaryKinds,
  type StructureTargetPage,
} from './structural-projection-read';

type Provenance = ReadableSirSnapshot['provenance'];
type IndexedAssociations = Map<RecordId, Map<Association['kind'], Association[]>>;

/** Provides indexed reads over one already-validated canonical fixture or admitted snapshot. */
export class InMemoryStructureFacts implements StructureFactsReader {
  public readonly snapshot: StructureReadSnapshot;
  public readonly contextless: boolean;
  readonly #contextsById: Map<string, Context> = new Map<string, Context>();
  readonly #byId: Map<RecordId, SirRecord> = new Map<RecordId, SirRecord>();
  readonly #outgoing: IndexedAssociations = new Map();
  readonly #incoming: IndexedAssociations = new Map();
  readonly #associationsById: Map<AssociationId, Association> = new Map<
    Association['id'],
    Association
  >();
  readonly #rolesBySubject: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #rootsByOwner: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #callsByCaller: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #callsByTarget: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #referencesByModule: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #resolutionsByReference: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #componentUsesByReference: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #authHandoffsByOperation: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #sqlWriteReferences: Record<SqlWriteLookup, Map<RecordId, SirRecord[]>> = {
    'claims-by-handoff': new Map(),
    'claims-by-effect': new Map(),
    'effects-by-target-reference': new Map(),
    'target-references-by-table': new Map(),
    'paths-by-continuation': new Map(),
  };
  readonly #definitions: SirRecord[] = [];
  readonly #modules: SirRecord[] = [];
  readonly #byKind: Map<SirRecord['kind'], RecordId[]> = new Map();
  readonly #referenceIds: Map<RecordId, RecordId[]> = new Map();
  readonly #byWorkflow: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #outboundByCall: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #assessmentsByRequest: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #ownersByGuard: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #childrenByRegion: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #transitionsByEndpoint: Map<RecordId, SirRecord[]> = new Map<RecordId, SirRecord[]>();
  readonly #coverageBySubject: Map<RecordId, Coverage[]> = new Map<
    RecordId,
    ReadableSirSnapshot['coverage'][number][]
  >();
  readonly #factsBySubject: Map<RecordId, FactProvenance[]> = new Map<
    RecordId,
    Provenance['facts'][number][]
  >();
  readonly #associationSupport: Map<AssociationId, AssociationProvenance> = new Map<
    Association['id'],
    Provenance['associations'][number]
  >();
  readonly #runs: Map<string, AnalysisRun> = new Map<string, Provenance['runs'][number]>();
  readonly #control: StructureReadControl;

  public constructor(input: ReadableSirSnapshot, control: StructureReadControl) {
    this.#control = control;

    const { snapshotId, schemaVersion, sourceRevisionId } = input;
    this.snapshot = { snapshotId, schemaVersion, sourceRevisionId };
    this.contextless = input.contexts.length === 0;
    for (const context of input.contexts) this.#contextsById.set(context.id, context);
    for (const record of input.records) {
      this.#byId.set(record.id, record);
      if (boundaryKinds.includes(record.kind) || record.kind === RecordKinds.SourceModule)
        this.#append(this.#byKind, record.kind, record.id);
      if (record.kind === RecordKinds.WrittenModuleReference)
        this.#append(this.#referenceIds, record.moduleId, record.id);
      if (record.kind === RecordKinds.SourceModule) this.#modules.push(record);
      if (record.kind === RecordKinds.SemanticRoleClaim)
        this.#append(this.#rolesBySubject, record.subjectId, record);
      if (record.kind === RecordKinds.CallSite && record.callerId !== undefined)
        this.#append(this.#callsByCaller, record.callerId, record);
      if (record.kind === RecordKinds.WrittenModuleReference)
        this.#append(this.#referencesByModule, record.moduleId, record);
      if (record.kind === RecordKinds.ModuleReferenceResolution)
        this.#append(this.#resolutionsByReference, record.referenceId, record);
      if (record.kind === RecordKinds.NextjsAppRouter.ComponentUse) {
        const [reference] =
          record.extensions?.[ExtensionFields.NextjsAppRouter.ComponentReference] ?? [];
        if (reference !== undefined)
          this.#append(this.#componentUsesByReference, reference, record);
      }
      if (record.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment) {
        const [operation] =
          record.extensions?.[ExtensionFields.AuthBackendBridge.AssessedHttpOperation] ?? [];
        if (operation !== undefined) this.#append(this.#authHandoffsByOperation, operation, record);
      }
      this.#indexSqlWriteReferences(record);
      if (record.kind === RecordKinds.WorkflowDefinition) this.#definitions.push(record);
      if (
        record.kind === RecordKinds.WorkflowStep ||
        record.kind === RecordKinds.WorkflowTransition
      )
        this.#append(this.#byWorkflow, record.workflowId, record);
      if (record.kind === RecordKinds.Frontend.OutboundHttpRequest) {
        const [call] = record.extensions?.[ExtensionFields.Frontend.RequestCallSite] ?? [];
        if (call !== undefined)
          this.#append(this.#outboundByCall, CanonicalIdentity.decodeRecordId(call), record);
      }
      if (record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment) {
        const [request] =
          record.extensions?.[ExtensionFields.FrontendBackendBridge.AssessedRequest] ?? [];
        if (request !== undefined)
          this.#append(
            this.#assessmentsByRequest,
            CanonicalIdentity.decodeRecordId(request),
            record,
          );
      }
      if ('guardId' in record && record.guardId !== undefined && record.ownerId !== undefined)
        this.#append(this.#ownersByGuard, record.guardId, record);
      if ('placement' in record && record.placement?.kind === 'child')
        this.#append(this.#childrenByRegion, record.placement.parentId, record);
      if (record.kind === RecordKinds.ControlPoint || record.kind === RecordKinds.BehaviorGroup)
        this.#append(this.#childrenByRegion, record.regionId, record);
      if (record.kind === RecordKinds.ControlFlowTransition) {
        this.#append(this.#transitionsByEndpoint, record.sourceId, record);
        if (record.targetId !== record.sourceId)
          this.#append(this.#transitionsByEndpoint, record.targetId, record);
      }
      if (
        'placement' in record &&
        record.placement?.kind === 'root' &&
        record.ownerId !== undefined
      )
        this.#append(this.#rootsByOwner, record.ownerId, record);
    }
    for (const call of input.records) {
      if (call.kind !== RecordKinds.CallSite) continue;
      const targets = new Set(
        call.applicableBindingIds.flatMap((id) => {
          const binding = this.#byId.get(id);
          return binding?.kind === RecordKinds.TargetBinding &&
            binding.referenceId === call.targetReferenceId
            ? [binding.callableId]
            : [];
        }),
      );
      for (const id of targets) this.#append(this.#callsByTarget, id, call);
    }
    for (const bucket of this.#byKind.values()) bucket.sort();
    for (const bucket of this.#referenceIds.values()) bucket.sort();
    for (const relation of input.associations) {
      this.#associationsById.set(relation.id, relation);
      this.#indexRelation(this.#outgoing, relation.sourceId, relation);
      this.#indexRelation(this.#incoming, relation.targetId, relation);
    }
    for (const buckets of this.#outgoing.values()) {
      for (const bucket of buckets.values())
        bucket.sort((a, b) => (a.targetId < b.targetId ? -1 : Number(a.targetId > b.targetId)));
    }
    for (const entry of input.coverage)
      this.#append(this.#coverageBySubject, entry.subjectId, entry);
    for (const fact of input.provenance.facts)
      this.#append(this.#factsBySubject, fact.subjectId, fact);
    for (const entry of input.provenance.associations)
      this.#associationSupport.set(entry.associationId, entry);
    for (const run of input.provenance.runs) this.#runs.set(run.id, run);
  }

  /** Reads the selected context definitions by exact ID. */
  public contexts(ids: readonly string[]): readonly Context[] {
    if (ids.length === 0) return [];
    this.#control.charge('statements', 1);
    return [...new Set(ids)].flatMap((id) => {
      const context = this.#contextsById.get(id);
      return context === undefined ? [] : [this.#consume(context)];
    });
  }

  /** Loads records by exact canonical identity. */
  public records(ids: readonly RecordId[]): readonly SirRecord[] {
    if (ids.length === 0) return [];
    this.#control.charge('statements', 1);
    return [...new Set(ids)].flatMap((id) => {
      const record = this.#byId.get(id);
      return record === undefined ? [] : [this.#consume(record)];
    });
  }

  public sourceModules(): readonly SirRecord[] {
    this.#control.charge('statements', 1);
    return this.#modules.map((record) => this.#consume(record));
  }

  public orderedRecords(page: StructureRecordPage): readonly RecordId[] {
    if (
      page.kinds.some((kind) => kind !== RecordKinds.SourceModule && !boundaryKinds.includes(kind))
    )
      throw new StructureReadError('outside-pilot');
    this.#control.charge('statements', 1);
    const ids = [...new Set(page.kinds)].flatMap((kind) => {
      const bucket = this.#byKind.get(kind) ?? [];
      const start = this.#targetOffset(bucket, page.after);
      const window = bucket.slice(start, start + page.limit);
      this.#control.charge('items', window.length);
      return window;
    });
    return ids
      .sort()
      .slice(0, page.limit)
      .map((id) => this.#consume(id));
  }

  public orderedReferences(page: StructureReferencePage): readonly RecordId[] {
    this.#control.charge('statements', 1);
    const bucket = this.#referenceIds.get(page.moduleId) ?? [];
    const start = this.#targetOffset(bucket, page.after);
    return bucket.slice(start, start + page.limit).map((id) => this.#consume(id));
  }

  /** Reads the requested canonical association buckets without visiting other endpoints. */
  public associations(lookup: StructureAssociationLookup): readonly Association[] {
    if (lookup.endpointIds.length === 0 || lookup.kinds.length === 0) return [];
    this.#control.charge('statements', 1);
    if (lookup.oppositeIds !== undefined) {
      const opposite = [...new Set(lookup.oppositeIds)];
      const kinds = [...new Set(lookup.kinds)];
      return [...new Set(lookup.endpointIds)].flatMap((endpoint) =>
        opposite.flatMap((id) =>
          kinds.flatMap((kind) => {
            this.#control.charge('items', 1);
            const [source, target] = lookup.direction === 'out' ? [endpoint, id] : [id, endpoint];
            const relation = this.#associationsById.get(
              CanonicalIdentity.associationId(kind, source, target),
            );
            return relation === undefined ? [] : [this.#consume(relation)];
          }),
        ),
      );
    }
    const index = lookup.direction === 'out' ? this.#outgoing : this.#incoming;
    const found: Association[] = [];
    for (const endpoint of new Set(lookup.endpointIds)) {
      const relations = index.get(endpoint);
      for (const kind of new Set(lookup.kinds)) {
        for (const relation of relations?.get(kind) ?? []) found.push(this.#consume(relation));
      }
    }
    return found;
  }

  /** Advances by bounded keyset lookups within the selected association buckets. */
  public orderedTargets(page: StructureTargetPage): readonly RecordId[] {
    this.#control.charge('statements', 1);
    const outgoing = this.#outgoing.get(page.sourceId);
    const candidates = new Set<RecordId>();
    for (const kind of new Set(page.kinds)) {
      const bucket = outgoing?.get(kind) ?? [];
      const start = this.#targetOffset(bucket, page.after);
      for (const { targetId } of bucket.slice(start, start + page.limit)) {
        this.#control.charge('items', 1);
        candidates.add(targetId);
      }
    }
    return [...candidates]
      .sort()
      .slice(0, page.limit)
      .map((id) => this.#consume(id));
  }

  #targetOffset(bucket: readonly (Association | RecordId)[], after: RecordId | undefined): number {
    if (after === undefined) return 0;
    let begin = 0;
    let end = bucket.length;
    while (begin < end) {
      this.#control.charge('items', 1);
      const middle = Math.floor((begin + end) / 2);
      const found = bucket[middle];
      if (found === undefined) throw new StructureReadError('unavailable');
      if ((typeof found === 'string' ? found : found.targetId) <= after) begin = middle + 1;
      else end = middle;
    }
    return begin;
  }

  /** Reads the exact semantic roles asserted for the requested subjects. */
  public roles(subjects: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#rolesBySubject, subjects);
  }

  /** Reads root placements by their canonical callable owner. */
  public callableRoots(owners: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#rootsByOwner, owners);
  }

  /** Reads invocation occurrences for the selected callers. */
  public callSites(callers: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#callsByCaller, callers);
  }

  public incomingCalls(target: RecordId): readonly SirRecord[] {
    return this.#lookup(this.#callsByTarget, [target]);
  }

  public moduleReferences(modules: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#referencesByModule, modules);
  }

  public moduleResolutions(references: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#resolutionsByReference, references);
  }

  public componentUses(references: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#componentUsesByReference, references);
  }

  public authHandoffs(operations: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#authHandoffsByOperation, operations);
  }

  public sqlWriteRecords(lookup: SqlWriteLookup, ids: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#sqlWriteReferences[lookup], ids);
  }

  #indexSqlWriteReferences(record: SirRecord): void {
    const index = this.#sqlWriteReferences;
    if (record.kind === RecordKinds.BackendSqlBridge.WriteClaim) {
      const [handoff] = record.extensions?.[ExtensionFields.BackendSqlBridge.BackendHandoff] ?? [];
      const [effect] = record.extensions?.[ExtensionFields.BackendSqlBridge.SqlWriteEffect] ?? [];
      if (handoff !== undefined) this.#append(index['claims-by-handoff'], handoff, record);
      if (effect !== undefined) this.#append(index['claims-by-effect'], effect, record);
    } else if (record.kind === RecordKinds.SqlDatabase.StatementEffect) {
      const [target] = record.extensions?.[ExtensionFields.SqlDatabase.ActionTargetReference] ?? [];
      if (target !== undefined) this.#append(index['effects-by-target-reference'], target, record);
    } else if (record.kind === RecordKinds.SqlDatabase.TargetReference) {
      const [table] = record.extensions?.[ExtensionFields.SqlDatabase.ResolvesTo] ?? [];
      if (table !== undefined) this.#append(index['target-references-by-table'], table, record);
    } else if (record.kind === RecordKinds.BehaviorPath && record.nextPathId !== undefined) {
      this.#append(index['paths-by-continuation'], record.nextPathId, record);
    }
  }

  public workflowDefinitions(): readonly SirRecord[] {
    this.#control.charge('statements', 1);
    return this.#definitions.map((record) => this.#consume(record));
  }

  public workflowEntries(workflowIds: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#byWorkflow, workflowIds);
  }

  public outboundRequests(calls: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#outboundByCall, calls);
  }

  public receiverAssessments(requests: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#assessmentsByRequest, requests);
  }

  public guardOwners(guards: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#ownersByGuard, guards);
  }

  /** Reads the complete direct contents of the specified executable regions. */
  public executableChildren(parents: readonly RecordId[]): readonly SirRecord[] {
    return this.#lookup(this.#childrenByRegion, parents);
  }

  /** Reads both endpoint buckets, merging transitions that touch two requested endpoints. */
  public transitions(endpoints: readonly RecordId[]): readonly SirRecord[] {
    const records = this.#lookup(this.#transitionsByEndpoint, endpoints);
    return [...new Map(records.map((record) => [record.id, record])).values()];
  }

  /** Reads all coverage and gaps keyed by an exact subject. */
  public coverage(subjects: readonly RecordId[]): ReadableSirSnapshot['coverage'] {
    return this.#lookup(this.#coverageBySubject, subjects);
  }

  public sourceBindingPolicy(): SourceBindingPolicyId {
    this.#control.charge('statements', 1);
    const versions = new Set<string>();
    for (const run of this.#runs.values()) {
      if (run.producer !== SourceBindingPolicy.producer) continue;
      versions.add(this.#consume(run).producerVersion);
      if (versions.size === 2) break;
    }
    return SourceBindingPolicy.fromVersions([...versions]);
  }

  /** Returns canonical assertion support and its exact producing runs. */
  public provenance(lookup: StructureProvenanceLookup): Provenance {
    const facts = this.#lookup(this.#factsBySubject, lookup.subjectIds);
    const associations: Provenance['associations'][number][] = [];
    if (lookup.associationIds.length > 0) this.#control.charge('statements', 1);
    for (const id of new Set(lookup.associationIds)) {
      const relation = this.#associationSupport.get(id);
      if (relation === undefined) throw new StructureReadError('unavailable');
      associations.push(this.#consume(relation));
    }
    const runIds = new Set<string>();
    for (const entry of [...facts, ...associations]) {
      for (const support of entry.supports) {
        this.#control.charge('items', 1 + support.evidenceIds.length);
        runIds.add(support.runId);
      }
    }
    if (runIds.size > 0) this.#control.charge('statements', 1);
    const runs = [...runIds].sort().map((id) => {
      const run = this.#runs.get(id);
      if (run === undefined) throw new StructureReadError('unavailable');
      return this.#consume(run);
    });
    return { facts, associations, runs };
  }

  #lookup<Value>(map: ReadonlyMap<RecordId, readonly Value[]>, ids: readonly RecordId[]): Value[] {
    if (ids.length === 0) return [];
    this.#control.charge('statements', 1);
    const found: Value[] = [];
    for (const id of new Set(ids))
      for (const row of map.get(id) ?? []) found.push(this.#consume(row));
    return found;
  }

  #consume<Value>(row: Value): Value {
    this.#control.charge('rows', 1);
    this.#control.charge('bytes', Buffer.byteLength(JSON.stringify(row)));
    return row;
  }

  #indexRelation(index: IndexedAssociations, id: RecordId, relation: Association): void {
    const byKind = index.get(id) ?? new Map<Association['kind'], Association[]>();
    this.#append(byKind, relation.kind, relation);
    index.set(id, byKind);
  }

  #append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
    const rows = map.get(key) ?? [];
    rows.push(value);
    map.set(key, rows);
  }
}
