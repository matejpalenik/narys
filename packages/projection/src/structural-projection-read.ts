import type {
  Association,
  AssociationId,
  Context,
  Record_BehaviorPath,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { SourceBindingPolicyId } from '@narys/semantic-model/domain/source-binding-policy';
import type { MemberEntry, ProjectionRequest, RouteStep } from '../contract/generated/model';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import pins from '../contract/generated/policy-pins.json';
import scopedPins from '../contract/scoped/generated/policy-pins.json';
import { scopedProjectionVersion, type ScopedProjectionRequest } from '../contract/scoped/model';
import { ProjectionNavigation, ProjectionScopeError } from './projection-navigation';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations } from './projection-relations';
import { StructureHttpClosure, type HttpPremiseReader } from './structure-http-closure';
import { WorkflowProjectionPremises } from './workflow-projection-premises';
import { InvocationPlacement } from './invocation-placement';
import { ProjectionSqlEffects } from './projection-sql-effects';
import { ProjectionBackendWrites } from './projection-backend-writes';
import { ProjectionBackendPaths } from './projection-backend-paths';
import { ProjectionAuthorization } from './projection-authorization';
import { ProjectionComponentUses } from './projection-component-uses';
import type { StructureFactSet } from './projection-facts';
import {
  ProjectionContextError,
  ProjectionContextPolicy,
  type ProjectionContextFailure,
} from './projection-context';

/** Identifies the selected request at the bounded canonical reader. */
export type StructureProjectionRequest = ProjectionRequest | ScopedProjectionRequest;

/** Identifies the immutable canonical data visible to one reader session. */
export type StructureReadSnapshot = Pick<
  ReadableSirSnapshot,
  'snapshotId' | 'sourceRevisionId' | 'schemaVersion'
>;

/** Selects a complete directional association bucket. */
export interface StructureAssociationLookup {
  readonly direction: 'out' | 'in';
  readonly endpointIds: readonly RecordId[];
  readonly kinds: readonly Association['kind'][];
  readonly oppositeIds?: readonly RecordId[];
}

/** Supplies a bounded, ordered section of one canonical source's association targets. */
export interface StructureTargetPage {
  readonly sourceId: RecordId;
  readonly kinds: readonly Association['kind'][];
  readonly after?: RecordId;
  readonly limit: number;
}

/** Reads an ordered window from the snapshot/kind/identity index. */
export interface StructureRecordPage {
  readonly kinds: readonly SirRecord['kind'][];
  readonly after?: RecordId;
  readonly limit: number;
}
export interface StructureReferencePage extends Omit<StructureRecordPage, 'kinds'> {
  readonly moduleId: RecordId;
}

export const boundaryKinds: readonly SirRecord['kind'][] = Object.freeze([
  RecordKinds.System,
  RecordKinds.Application,
  RecordKinds.Component,
  RecordKinds.Resource,
  RecordKinds.DataResource,
]);

/** Selects exact canonical assertion subjects and associations. */
export interface StructureProvenanceLookup {
  readonly subjectIds: readonly RecordId[];
  readonly associationIds: readonly Association['id'][];
}

export type { StructureFactSet } from './projection-facts';

/** Names the counters charged by a reader or materializer. */
export type StructureReadResource = 'statements' | 'rows' | 'bytes' | 'items';

/** Sets server-owned limits for one scoped read. */
export interface StructureReadLimits extends Readonly<Record<StructureReadResource, number>> {
  readonly timeoutMs: number;
}

/** Carries accounting and one monotonic deadline across a scoped read. */
export interface StructureReadControl {
  readonly signal: AbortSignal;
  readonly deadlineAtMs: number;
  /** Returns the remaining units of the given resource. */
  remaining(resource: StructureReadResource): number;
  /** Charges units and throws if work cannot continue within the request bounds. */
  charge(resource: StructureReadResource, units: number): void;
}

/** Describes a refused or failed scoped read. */
export type StructureReadFailure =
  | ProjectionContextFailure
  | 'outside-pilot'
  | 'unavailable'
  | 'invalid-selection'
  | 'reader-limit'
  | 'deadline'
  | 'cancelled'
  | 'storage-failure';

/** Carries a complete result or the reason the read could not produce one. */
export type StructureReadResult<Value> =
  | { readonly kind: 'ready'; readonly value: Value }
  | { readonly kind: 'failed'; readonly reason: StructureReadFailure };

/** Stops a lookup before an unproved collection reaches the projection engine. */
export class StructureReadError extends Error {
  public constructor(
    readonly reason: StructureReadFailure,
    options?: ErrorOptions,
  ) {
    super(reason, options);
    this.name = 'StructureReadError';
  }
}

/** Counts work and links the request cancellation to the semantic deadline. */
export class StructureReadBudget implements StructureReadControl {
  public readonly signal: AbortSignal;
  public readonly deadlineAtMs: number;
  readonly #spent: Record<StructureReadResource, number> = {
    statements: 0,
    rows: 0,
    bytes: 0,
    items: 0,
  };
  readonly #limits: StructureReadLimits;
  readonly #requestSignal: AbortSignal | undefined;

  public constructor(limits: StructureReadLimits, requestSignal?: AbortSignal) {
    const { statements, rows, bytes, items, timeoutMs } = limits;
    if (![statements, rows, bytes, items, timeoutMs].every(StructureReadBudget.#validUnits)) {
      throw new RangeError('Read limits must be nonnegative safe integers.');
    }
    this.#limits = Object.freeze({ statements, rows, bytes, items, timeoutMs });
    this.#requestSignal = requestSignal;

    this.deadlineAtMs = performance.now() + timeoutMs;
    const timer = AbortSignal.timeout(timeoutMs);
    this.signal = requestSignal === undefined ? timer : AbortSignal.any([requestSignal, timer]);
  }

  /** Bounds a semantic stage while preserving capacity for later checks on the same request. */
  public static reserve(
    shared: StructureReadControl,
    resources: Readonly<Partial<Record<StructureReadResource, number>>>,
  ): StructureReadControl {
    const reserved = { ...resources };
    if (!Object.values(reserved).every(StructureReadBudget.#validUnits)) {
      throw new RangeError('Reserved read capacity must be a nonnegative safe integer.');
    }
    const remaining = (resource: StructureReadResource) =>
      Math.max(0, shared.remaining(resource) - (reserved[resource] ?? 0));
    return {
      signal: shared.signal,
      deadlineAtMs: shared.deadlineAtMs,
      remaining,
      charge(resource, units) {
        if (units > remaining(resource)) {
          shared.charge(resource, 0);
          throw new StructureReadError('reader-limit');
        }
        shared.charge(resource, units);
      },
    };
  }

  public remaining(resource: StructureReadResource): number {
    return this.#limits[resource] - this.#spent[resource];
  }

  /** Returns counters and elapsed time without semantic or authorization data. */
  public metrics(): Readonly<Record<StructureReadResource, number>> & {
    readonly elapsedMs: number;
  } {
    return {
      ...this.#spent,
      elapsedMs: Math.max(
        0,
        Math.round(performance.now() - (this.deadlineAtMs - this.#limits.timeoutMs)),
      ),
    };
  }

  public charge(resource: StructureReadResource, units: number): void {
    if (this.#requestSignal?.aborted === true) throw new StructureReadError('cancelled');
    if (this.signal.aborted || performance.now() >= this.deadlineAtMs)
      throw new StructureReadError('deadline');
    if (!StructureReadBudget.#validUnits(units)) {
      throw new RangeError('Read work must be a nonnegative safe integer.');
    }
    if (units > this.remaining(resource)) throw new StructureReadError('reader-limit');
    this.#spent[resource] += units;
  }

  static #validUnits(this: void, units: number): boolean {
    return Number.isSafeInteger(units) && units >= 0;
  }
}

/** A canonical lookup may be synchronous in memory or asynchronous over persistence. */
type CanonicalLookup<Value> = Value | Promise<Value>;

/** Selects an indexed intrinsic reference in the backend SQL witness chain. */
export type SqlWriteLookup =
  | 'claims-by-handoff'
  | 'claims-by-effect'
  | 'effects-by-target-reference'
  | 'target-references-by-table'
  | 'paths-by-continuation';

/** Reads complete canonical buckets in one verified view within a shared work budget. */
export interface StructureFactsReader extends HttpPremiseReader {
  readonly snapshot: StructureReadSnapshot;
  readonly contextless: boolean;
  /** Reads the bounded snapshot-level source binding marker for workspace inspection. */
  sourceBindingPolicy?(): CanonicalLookup<SourceBindingPolicyId>;
  /** Loads only the explicitly selected context definitions. */
  contexts(ids: readonly string[]): CanonicalLookup<readonly Context[]>;
  /** Loads the canonical records present for the exact requested keys. */
  records(ids: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Loads canonical source modules for a pinned workspace inventory view. */
  sourceModules(): CanonicalLookup<readonly SirRecord[]>;
  /** Older readers without this index cannot answer the architectural overview. */
  orderedRecords?(page: StructureRecordPage): CanonicalLookup<readonly RecordId[]>;
  orderedReferences?(page: StructureReferencePage): CanonicalLookup<readonly RecordId[]>;
  /** Returns every matching association, including a complete empty result where applicable. */
  associations(lookup: StructureAssociationLookup): CanonicalLookup<readonly Association[]>;
  /** Reads unique targets in ascending canonical ID order after the given position. */
  orderedTargets(page: StructureTargetPage): CanonicalLookup<readonly RecordId[]>;
  /** Returns all semantic role claims for the subjects. */
  roles(subjects: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Returns all canonical root placements owned by the callables. */
  callableRoots(owners: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Returns call sites for the selected callers, including unplaced occurrences. */
  callSites(callers: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Retrieves candidate occurrences by bound callable. Older stores may lack this index. */
  incomingCalls?(target: RecordId): CanonicalLookup<readonly SirRecord[]>;
  /** Reads the written module references in the specified issuing modules. */
  moduleReferences(modules: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Reads the admitted resolutions for the exact written references. */
  moduleResolutions(references: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Reads component uses of the selected written module references. */
  componentUses(references: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Reads auth handoff assessments of the selected mounted operations. */
  authHandoffs(operations: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Reads the canonical records that have these exact reference targets. */
  sqlWriteRecords(
    lookup: SqlWriteLookup,
    ids: readonly RecordId[],
  ): CanonicalLookup<readonly SirRecord[]>;
  /** Reads the workflow definitions used by the system's workflow index. */
  workflowDefinitions(): CanonicalLookup<readonly SirRecord[]>;
  /** Reads the complete steps and transitions of the specified workflows. */
  workflowEntries(workflowIds: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Returns direct executable children, control points, and summaries of these regions. */
  executableChildren(parents: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Returns all transitions incident to at least one requested endpoint. */
  transitions(endpoints: readonly RecordId[]): CanonicalLookup<readonly SirRecord[]>;
  /** Returns all applicable coverage entries and gap identifiers. */
  coverage(subjects: readonly RecordId[]): CanonicalLookup<ReadableSirSnapshot['coverage']>;
  /** Returns all selected assertions with their support and producer runs. */
  provenance(lookup: StructureProvenanceLookup): CanonicalLookup<ReadableSirSnapshot['provenance']>;
}

const localMemberKinds = new Set<SirRecord['kind']>([
  RecordKinds.SourceModule,
  RecordKinds.TypeDeclaration,
  RecordKinds.ClassDeclaration,
  RecordKinds.InterfaceDeclaration,
  RecordKinds.Callable,
]);

/** Certifies the visible members in a checked prefix without supplying an exact scope total. */
export class VerifiedMemberPrefix {
  private constructor(
    readonly scopeId: string,
    readonly entries: readonly MemberEntry[],
    readonly next: RecordId | undefined,
  ) {}

  /** Identifies contexts whose membership has a stable canonical keyset order. */
  public static supportsRequest(request: ScopedProjectionRequest): boolean {
    return (
      VerifiedStructureFacts.supportsRequest(request) &&
      request.scope.lens === 'structure' &&
      request.scope.perspective === 'implementation' &&
      request.scope.context.kind === 'contextless' &&
      request.scope.route.length === 0 &&
      request.expandedNodeIds.length === 0 &&
      request.budget.maxPrimary <= request.budget.maxNodes
    );
  }

  /** Reads one reproducible visible prefix and its next checked storage position. */
  public static async collect(
    reader: StructureFactsReader,
    request: ScopedProjectionRequest,
    control: StructureReadControl,
    after?: string,
  ): Promise<StructureReadResult<VerifiedMemberPrefix>> {
    const { anchor, perspective, context, snapshotId } = request.scope;
    if (
      snapshotId !== reader.snapshot.snapshotId ||
      reader.snapshot.schemaVersion !== '0.1.0-draft.4'
    )
      return { kind: 'failed', reason: 'unavailable' };
    if (!this.supportsRequest(request) || anchor.kind !== 'record')
      return { kind: 'failed', reason: 'reader-limit' };

    const scope = new StructureClosure(reader, control);
    const rootId = CanonicalIdentity.decodeRecordId(anchor.recordId);
    const [root] = await reader.records([rootId]);
    if (root?.id !== rootId || root.kind !== RecordKinds.SourceModule)
      return { kind: 'failed', reason: 'reader-limit' };
    scope.add([root]);
    const kinds = ProjectionNavigation.membershipKinds('structure', perspective);
    const limit = Math.min(request.budget.maxPrimary, 64);
    const offset = after === undefined ? undefined : CanonicalIdentity.decodeRecordId(after);
    const targets = await reader.orderedTargets({
      sourceId: rootId,
      kinds,
      limit: limit + 1,
      ...(offset === undefined ? {} : { after: offset }),
    });
    control.charge('items', targets.length);
    let previous = offset;
    for (const id of targets) {
      if (previous !== undefined && id <= previous)
        return { kind: 'failed', reason: 'unavailable' };
      previous = id;
    }
    if (targets.length > limit + 1) return { kind: 'failed', reason: 'unavailable' };
    const examined = targets.slice(0, limit);
    const associations = await scope.relations('out', [rootId], kinds, examined);
    const records = await scope.load(examined);
    if (examined.some((id) => !associations.some(({ targetId }) => targetId === id)))
      return { kind: 'failed', reason: 'unavailable' };
    const provenance = await reader.provenance({
      subjectIds: [rootId, ...examined],
      associationIds: associations.map(({ id }) => id),
    });
    control.charge('items', provenance.facts.length + provenance.associations.length);
    const { facts } = ProjectionContextPolicy.resolve(context, []).knowledge({
      records: [root, ...records],
      associations,
      provenance,
      coverage: [],
    });
    const eligible = new Map<RecordId, SirRecord>(
      facts.records.map((record) => [record.id, record]),
    );
    if (!eligible.has(root.id)) return { kind: 'failed', reason: 'unsupported-context' };
    const navigation = new ProjectionNavigation(
      { ...facts, sourceRevisionId: reader.snapshot.sourceRevisionId },
      eligible,
      true,
    );
    const included = navigation.membership(root.id, 'structure', perspective);
    const entries = examined.flatMap((id): readonly MemberEntry[] => {
      const record = eligible.get(id);
      if (record === undefined || !included.has(id)) return [];
      return [
        {
          recordId: id,
          recordKind: record.kind,
          ...ProjectionNavigation.label(record),
          navigation: [],
        },
      ];
    });
    const next = targets.length > limit ? examined.at(-1) : undefined;
    if (entries.length === 0 && next === undefined && after === undefined)
      return { kind: 'failed', reason: 'reader-limit' };
    return {
      kind: 'ready',
      value: new VerifiedMemberPrefix(ProjectionKeys.scope(request.scope), entries, next),
    };
  }
}

/** Holds complete facts for one supported structural request. */
export class VerifiedStructureFacts {
  private constructor(
    readonly snapshot: StructureReadSnapshot,
    readonly request: StructureProjectionRequest,
    readonly facts: StructureFactSet,
    readonly contexts: readonly Context[],
  ) {}

  /** Identifies candidate requests before reading the anchor and context from storage. */
  public static supportsRequest(request: StructureProjectionRequest): boolean {
    const { scope } = request;
    const scoped = request.schemaVersion === scopedProjectionVersion;
    const policy = scoped ? scopedPins : pins;
    if (
      scope.anchor.kind === 'workspace-index' &&
      scoped &&
      request.schemaVersion === policy.version &&
      scope.policyVersion === policy.version &&
      scope.policyDigest === policy.policyDigest
    )
      return (
        scope.lens === 'workspace-index' &&
        scope.perspective === 'implementation' &&
        scope.route.length === 0 &&
        request.expandedNodeIds.length === 0 &&
        request.mode === 'membership'
      );
    return (
      request.schemaVersion === policy.version &&
      scope.policyVersion === policy.version &&
      scope.policyDigest === policy.policyDigest &&
      scope.anchor.kind === 'record' &&
      (scoped
        ? request.mode === 'control-flow'
          ? scope.perspective === 'behaviour' &&
            (scope.lens === 'body' ||
              scope.lens === 'behaviour' ||
              scope.lens === 'referenced-target')
          : (request.expandedNodeIds.length === 0 ||
              (request.mode === 'architecture' && scope.lens === 'structure')) &&
            (scope.lens === 'structure' ||
              scope.lens === 'capabilities' ||
              scope.lens === 'implementations' ||
              scope.lens === 'referenced-target' ||
              (scope.lens === 'workflow' && scope.perspective === 'workflow'))
        : scope.lens === 'structure' &&
          scope.perspective === 'implementation' &&
          scope.context.kind === 'contextless' &&
          scope.route.length === 0 &&
          request.expandedNodeIds.length === 0 &&
          (request.mode === 'architecture' || request.mode === 'membership'))
    );
  }

  /** Checks the exact request, including the cursor, before using the narrowed collection. */
  public accepts(request: StructureProjectionRequest): boolean {
    return (
      CanonicalIdentity.serialize(request, 'preserve') ===
      CanonicalIdentity.serialize(this.request, 'preserve')
    );
  }

  /** Loads all canonical scene buckets needed by the existing structural materializer. */
  public static async collect(
    reader: StructureFactsReader,
    request: StructureProjectionRequest,
    control: StructureReadControl,
  ): Promise<StructureReadResult<VerifiedStructureFacts>> {
    try {
      if (request.scope.snapshotId !== reader.snapshot.snapshotId)
        return { kind: 'failed', reason: 'unavailable' };
      const { anchor, lens, context } = request.scope;
      const scoped = request.schemaVersion === scopedProjectionVersion;
      if (
        !this.supportsRequest(request) ||
        (!scoped && !reader.contextless) ||
        reader.snapshot.schemaVersion !== '0.1.0-draft.4'
      )
        return { kind: 'failed', reason: 'outside-pilot' };
      if (request.budget.maxPrimary > request.budget.maxNodes)
        return { kind: 'failed', reason: 'invalid-selection' };
      let contexts =
        scoped && context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      if (scoped) ProjectionContextPolicy.resolve(context, contexts);

      const scope = new StructureClosure(reader, control);
      const rootId =
        anchor.kind === 'record'
          ? CanonicalIdentity.decodeRecordId(anchor.recordId)
          : reader.snapshot.sourceRevisionId;
      const [root] = await reader.records([rootId]);
      if (root === undefined) return { kind: 'failed', reason: 'invalid-selection' };
      if (root.id !== rootId) return { kind: 'failed', reason: 'unavailable' };
      scope.add([root]);
      if (scoped) await scope.route(request.scope.route);

      let subjects: readonly RecordId[];
      if (anchor.kind === 'workspace-index') {
        const modules = await reader.sourceModules();
        scope.add(modules);
        await scope.load(modules.flatMap(({ evidenceIds }) => evidenceIds));
        subjects = [root.id, ...modules.map(({ id }) => id)];
      } else if (request.mode === 'control-flow') {
        const executable = await scope.executable(root, lens);
        subjects = [...new Set([root.id, ...executable])].sort();
      } else if (lens === 'workflow' && scoped) {
        subjects = await scope.workflow(root);
      } else {
        const memberLens =
          lens === 'referenced-target'
            ? root.kind === RecordKinds.Operation
              ? 'implementations'
              : 'structure'
            : lens;
        if (
          memberLens !== 'structure' &&
          memberLens !== 'capabilities' &&
          memberLens !== 'implementations'
        )
          return { kind: 'failed', reason: 'outside-pilot' };
        subjects = await VerifiedStructureFacts.#architecture(scope, root, memberLens, request);
        if (scoped && root.kind === RecordKinds.System) await scope.workflowDefinitions();
      }

      scope.add(await reader.roles(subjects));
      const ownerIds = (scoped ? subjects : [root.id]).flatMap((id) => {
        const record = scope.record(id);
        return 'ownerId' in record && record.ownerId !== undefined ? [record.ownerId] : [];
      });
      const coverage = await reader.coverage([
        ...new Set([...subjects, ...ownerIds, ...scope.coverageSubjects]),
      ]);
      await scope.load(coverage.flatMap(({ gapIds }) => gapIds));
      const provenance = await reader.provenance({
        subjectIds: scoped ? [...scope.records.keys()].sort() : subjects,
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const facts: StructureFactSet = {
        records: [...scope.records.values()],
        associations: [...scope.associations.values()],
        coverage,
        provenance,
      };
      if (scoped && lens === 'workflow' && root.kind === RecordKinds.System) {
        const ids = new Set(context.kind === 'selected' ? context.ids : []);
        for (const record of facts.records)
          if (record.contextId !== undefined) ids.add(record.contextId);
        for (const assertion of [...provenance.facts, ...provenance.associations]) {
          for (const support of assertion.supports)
            if (support.contextId !== undefined) ids.add(support.contextId);
        }
        if (ids.size > contexts.length) contexts = await reader.contexts([...ids].sort());
      }
      return {
        kind: 'ready',
        value: new VerifiedStructureFacts(
          reader.snapshot,
          structuredClone(request),
          facts,
          contexts,
        ),
      };
    } catch (error) {
      if (error instanceof ProjectionContextError) return { kind: 'failed', reason: error.reason };
      if (error instanceof StructureReadError) return { kind: 'failed', reason: error.reason };
      if (error instanceof ProjectionScopeError)
        return { kind: 'failed', reason: 'invalid-selection' };
      throw error;
    }
  }

  static async #architecture(
    scope: StructureClosure,
    root: SirRecord,
    lens: Parameters<ProjectionNavigation['membership']>[1],
    request: StructureProjectionRequest,
  ): Promise<readonly RecordId[]> {
    const { perspective } = request.scope;
    const scoped = request.schemaVersion === scopedProjectionVersion;
    const supportedRoot = scoped
      ? ProjectionNavigation.supportsStructuralAnchor(root, perspective)
      : root.kind === RecordKinds.SourceModule;
    if (!supportedRoot) throw new StructureReadError('outside-pilot');

    const structure = ProjectionNavigation.membershipKinds('structure', perspective);
    const capabilities = ProjectionNavigation.membershipKinds('capabilities', perspective);
    const rootRelations = await scope.relations(
      'out',
      [root.id],
      ProjectionNavigation.membershipKinds(lens, perspective),
    );
    await scope.load(rootRelations.map(({ targetId }) => targetId));
    const navigation = new ProjectionNavigation(scope.navigationInput(), scope.records, scoped);
    const members = [...navigation.membership(root.id, lens, perspective).keys()].map((id) =>
      scope.record(id),
    );
    if (!scoped && members.some(({ kind }) => !localMemberKinds.has(kind)))
      throw new StructureReadError('outside-pilot');

    const subjects = new Set([root.id, ...members.map(({ id }) => id)]);
    if (scoped && request.expandedNodeIds.length > 0) {
      const scopeId = ProjectionKeys.scope(request.scope);
      const requested = new Set(request.expandedNodeIds);
      let visible: { readonly id: string; readonly route: readonly RouteStep[] }[] = [
        ...navigation.membership(root.id, lens, perspective),
      ].map(([id, supportIds]) => ({
        id,
        route: [{ kind: lens, fromId: root.id, toId: id, supportIds }],
      }));
      while (visible.length > 0 && requested.size > 0) {
        const expanded = visible.filter(({ id, route }) =>
          requested.delete(ProjectionKeys.placement(scopeId, id, route)),
        );
        const relations = await scope.relations(
          'out',
          expanded.map(({ id }) => scope.record(id).id),
          structure,
        );
        await scope.load(relations.map(({ targetId }) => targetId));
        const local = new ProjectionNavigation(scope.navigationInput(), scope.records, true);
        visible = expanded.flatMap(({ id, route }) =>
          [...local.membership(id, 'structure', perspective)].map(([child, supportIds]) => ({
            id: child,
            route: [...route, { kind: 'structure', fromId: id, toId: child, supportIds }],
          })),
        );
        for (const { id } of visible) subjects.add(scope.record(id).id);
      }
      if (requested.size > 0) throw new StructureReadError('invalid-selection');
    }
    const subjectIds = [...subjects].sort();
    const actionKinds: Association['kind'][] = [...structure, ...capabilities];
    if (scoped) actionKinds.push(AssociationKinds.ImplementedBy);
    const actions = await scope.relations('out', subjectIds, actionKinds);
    await scope.load(actions.map(({ targetId }) => targetId));
    const callableIds = (scoped ? subjectIds.map((id) => scope.record(id)) : members).flatMap(
      (record) => (record.kind === RecordKinds.Callable ? [record.id] : []),
    );
    await scope.roots(callableIds);
    if (scoped && request.mode === 'architecture') {
      const callers = new Set(callableIds);
      if (InvocationPlacement.supports(request.scope)) {
        const exposed = actions.flatMap(({ kind, sourceId, targetId }) =>
          kind === AssociationKinds.ExposesOperation &&
          InvocationPlacement.responsibility(scope.record(sourceId))
            ? [targetId]
            : [],
        );
        const implementations = await scope.relations('out', exposed, [
          AssociationKinds.ImplementedBy,
        ]);
        await scope.load(implementations.map(({ targetId }) => targetId));
        for (const { kind, targetId } of [...actions, ...implementations]) {
          if (kind !== AssociationKinds.ImplementedBy && kind !== AssociationKinds.StructuralPart)
            continue;
          const target = scope.record(targetId);
          if (target.kind === RecordKinds.Callable) callers.add(target.id);
        }
      }
      const calls = await scope.invocations([...callers].sort());
      await scope.modules(
        subjectIds.filter((id) => scope.record(id).kind === RecordKinds.SourceModule),
      );
      await StructureHttpClosure.collect(scope, scope.reader, subjectIds, calls);
      await scope.backendWitnesses(subjectIds);
      if (perspective === 'data') {
        const statements = subjectIds.filter(
          (id) => scope.record(id).kind === RecordKinds.SqlDatabase.SqlStatementDefinition,
        );
        const definitions = await scope.relations('out', statements, [
          AssociationKinds.SqlDatabase.SpecifiesStatementEffect,
        ]);
        const effects = await scope.load(definitions.map(({ targetId }) => targetId));
        const dependent = await scope.load(effects.flatMap(ProjectionSqlEffects.links));
        await scope.load(dependent.flatMap(ProjectionSqlEffects.links));
      }
    }

    if (request.mode === 'architecture') {
      const kinds = scoped
        ? [
            ...ProjectionNavigation.directRelationshipKinds,
            ...ProjectionRelations.workImplementationKinds,
          ]
        : ProjectionNavigation.directRelationshipKinds;
      const outgoing = await scope.relations('out', subjectIds, kinds);
      const incoming = await scope.relations('in', subjectIds, kinds);
      await scope.load(
        [...outgoing, ...incoming].flatMap(({ sourceId, targetId }) => [sourceId, targetId]),
      );
      const work = [...outgoing, ...incoming].filter(({ kind }) =>
        ProjectionRelations.isWorkImplementation(kind),
      );
      await scope.load([
        ...work.flatMap(({ sourceId, targetId }) => [
          ...scope.record(sourceId).evidenceIds,
          ...scope.record(targetId).evidenceIds,
        ]),
        ...(await scope.associationSource(work)),
      ]);
    }

    return subjectIds;
  }
}

/** Accumulates canonical records and associations returned by complete indexed lookups. */
export class StructureClosure {
  public readonly records: Map<RecordId, SirRecord> = new Map<RecordId, SirRecord>();
  public readonly associations: Map<AssociationId, Association> = new Map<
    Association['id'],
    Association
  >();
  public readonly coverageSubjects: Set<RecordId> = new Set<RecordId>();
  readonly #control: StructureReadControl;

  public constructor(
    readonly reader: StructureFactsReader,
    control: StructureReadControl,
  ) {
    this.#control = control;
  }

  /** Loads provenance only for the named relationships whose source proves their applicability. */
  public async associationSource(
    links: readonly Association[],
  ): Promise<readonly RecordId<typeof RecordKinds.SourceSpan>[]> {
    if (links.length === 0) return [];
    const { associations } = await this.reader.provenance({
      subjectIds: [],
      associationIds: [...new Set(links.map(({ id }) => id))].sort(),
    });
    this.#control.charge('items', associations.length);
    return associations.flatMap(({ supports }) =>
      supports.flatMap(({ evidenceIds }) => evidenceIds),
    );
  }

  /** Loads the selected auth paths and write claims of visible operations and tables. */
  public async backendWitnesses(subjects: readonly RecordId[]): Promise<void> {
    const mounted = await this.relations(
      'out',
      subjects.filter((id) => this.record(id).kind === RecordKinds.Application),
      [AssociationKinds.Backend.HasRouteRegistration],
    );
    const exposed = await this.relations(
      'out',
      mounted.map(({ targetId }) => targetId),
      [AssociationKinds.Backend.ExposesHttpOperation],
    );
    const operations = [
      ...subjects.filter((id) => this.record(id).kind === RecordKinds.Operation),
      ...exposed.map(({ targetId }) => targetId),
    ];
    await this.load([...mounted.map(({ targetId }) => targetId), ...operations]);
    const assessments = await this.reader.authHandoffs(operations);
    const namespaces = await this.relations(
      'out',
      subjects.filter((id) => this.record(id).kind === RecordKinds.DataResource),
      [AssociationKinds.SqlDatabase.ContainsSchemaNamespace],
    );
    const contained = await this.relations(
      'out',
      namespaces.map(({ targetId }) => targetId),
      [AssociationKinds.SqlDatabase.ContainsSchemaObject],
    );
    await this.load(namespaces.map(({ targetId }) => targetId));
    const tables = [
      ...subjects.filter((id) => this.record(id).kind === RecordKinds.SqlDatabase.Table),
      ...(await this.load(contained.map(({ targetId }) => targetId)))
        .filter(({ kind }) => kind === RecordKinds.SqlDatabase.Table)
        .map(({ id }) => id),
    ];
    const starts = await this.relations('out', operations, [
      AssociationKinds.Backend.HasBehaviorPath,
    ]);
    const forwardPaths = await this.#backendPaths(
      starts.map(({ targetId }) => targetId),
      'forward',
    );
    const forwardHandoffs = await this.relations(
      'out',
      forwardPaths.map(({ id }) => id),
      [AssociationKinds.Backend.HasDataAccessHandoff],
    );
    const forwardClaims = await this.reader.sqlWriteRecords(
      'claims-by-handoff',
      forwardHandoffs.map(({ targetId }) => targetId),
    );
    const reverse = await this.#tableWriters(tables);
    const claims = [...forwardClaims, ...reverse.claims];
    const handoffs = await this.load(
      [...forwardHandoffs, ...reverse.handoffs].map(({ targetId }) => targetId),
    );
    if (claims.length === 0 && assessments.length === 0) return;
    this.add([...claims, ...assessments]);
    const paths = [
      ...new Map([...forwardPaths, ...reverse.paths].map((path) => [path.id, path])).values(),
    ];
    await this.#backendMounts([...operations, ...reverse.operations]);
    const calls = await this.load(
      paths.flatMap((path) => [
        ...path.requiredTrueGuardIds,
        ...path.requiredFalseGuardIds,
        ...path.selectedBindingIds,
        ...(path.callableId === undefined ? [] : [path.callableId]),
        ...(path.leadingCallSiteId === undefined ? [] : [path.leadingCallSiteId]),
      ]),
    );
    await this.load(
      calls.flatMap((record) => {
        if (record.kind === RecordKinds.CallSite) return [record.targetReferenceId];
        if (record.kind === RecordKinds.TargetBinding)
          return [record.referenceId, record.callableId];
        return [];
      }),
    );
    await this.#authorizationDetails(assessments);
    if (claims.length === 0) return;
    const effects = await this.load(claims.flatMap(ProjectionBackendWrites.effectIds));
    const definitions = await this.relations(
      'in',
      effects.map(({ id }) => id),
      [AssociationKinds.SqlDatabase.SpecifiesStatementEffect],
    );
    await this.load(definitions.map(({ sourceId }) => sourceId));
    const references = await this.load(effects.flatMap(ProjectionSqlEffects.links));
    const targets = await this.load(references.flatMap(ProjectionSqlEffects.links));
    await this.#backendTables(
      targets.filter(({ kind }) => kind === RecordKinds.SqlDatabase.Table).map(({ id }) => id),
    );
    await this.load([
      ...handoffs.flatMap(({ evidenceIds }) => evidenceIds),
      ...claims.flatMap((record) =>
        record.kind === RecordKinds.BackendSqlBridge.WriteClaim
          ? ProjectionBackendWrites.evidenceIds(record)
          : [],
      ),
    ]);
  }

  async #authorizationDetails(assessments: readonly SirRecord[]): Promise<void> {
    if (assessments.length === 0) return;
    const roles = await this.load(assessments.flatMap(ProjectionAuthorization.links));
    const links = await this.relations(
      'out',
      assessments.flatMap(ProjectionAuthorization.gateIds),
      ProjectionAuthorization.gateRelations,
    );
    const subjects = await this.load(links.map(({ targetId }) => targetId));
    await this.load([...roles, ...subjects].flatMap(({ evidenceIds }) => evidenceIds));
  }

  async #tableWriters(tables: readonly RecordId[]): Promise<{
    readonly claims: readonly SirRecord[];
    readonly paths: readonly Record_BehaviorPath[];
    readonly handoffs: readonly Association[];
    readonly operations: readonly RecordId[];
  }> {
    const references = await this.reader.sqlWriteRecords('target-references-by-table', tables);
    const effects = await this.reader.sqlWriteRecords(
      'effects-by-target-reference',
      references.map(({ id }) => id),
    );
    const claims = await this.reader.sqlWriteRecords(
      'claims-by-effect',
      effects.map(({ id }) => id),
    );
    const handoffs = await this.relations(
      'in',
      claims.flatMap((record) =>
        record.kind === RecordKinds.BackendSqlBridge.WriteClaim
          ? (record.extensions?.[ExtensionFields.BackendSqlBridge.BackendHandoff] ?? [])
          : [],
      ),
      [AssociationKinds.Backend.HasDataAccessHandoff],
    );
    const paths = await this.#backendPaths(
      handoffs.map(({ sourceId }) => sourceId),
      'reverse',
    );
    const entries = await this.relations(
      'in',
      paths.map(({ id }) => id),
      [AssociationKinds.Backend.HasBehaviorPath],
    );
    return { claims, paths, handoffs, operations: entries.map(({ sourceId }) => sourceId) };
  }

  async #backendPaths(
    starts: readonly RecordId[],
    direction: 'forward' | 'reverse',
  ): Promise<readonly Record_BehaviorPath[]> {
    const paths = new Map<RecordId, Record_BehaviorPath>();
    let batch = await this.load(starts);
    while (batch.length > 0) {
      const recent: Record_BehaviorPath[] = [];
      for (const record of batch) {
        if (record.kind !== RecordKinds.BehaviorPath || paths.has(record.id)) continue;
        paths.set(record.id, record);
        recent.push(record);
      }
      if (recent.length === 0) break;
      if (direction === 'forward') {
        batch = await this.load(
          recent.flatMap(({ nextPathId }) => (nextPathId === undefined ? [] : [nextPathId])),
        );
      } else {
        batch = [
          ...(await this.reader.sqlWriteRecords(
            'paths-by-continuation',
            recent.map(({ id }) => id),
          )),
        ];
        this.add(batch);
      }
    }
    return [...paths.values()];
  }

  async #backendMounts(operations: readonly RecordId[]): Promise<void> {
    const handlers = await this.load(operations);
    const registrations = await this.relations('in', operations, [
      AssociationKinds.Backend.ExposesHttpOperation,
    ]);
    const ids = registrations.map(({ sourceId }) => sourceId);
    const mounts = await this.load(ids);
    const owners = await this.relations('in', ids, [AssociationKinds.Backend.HasRouteRegistration]);
    const declarations = await this.relations('out', ids, [
      AssociationKinds.Backend.RegistersRoute,
    ]);
    const premises = await this.load([
      ...owners.map(({ sourceId }) => sourceId),
      ...declarations.map(({ targetId }) => targetId),
      ...mounts.flatMap((record) =>
        record.kind === RecordKinds.Backend.RouteRegistration
          ? (record.extensions?.[ExtensionFields.Backend.MountContext] ?? [])
          : [],
      ),
    ]);
    const bindings = await this.load(
      [...handlers, ...mounts, ...premises].flatMap((record) => {
        const { references, bindings } = ProjectionBackendPaths.handlerIds(record);
        return [...references, ...bindings];
      }),
    );
    await this.load(
      bindings.flatMap((record) =>
        record.kind === RecordKinds.TargetBinding ? [record.callableId] : [],
      ),
    );
  }

  async #backendTables(tables: readonly RecordId[]): Promise<void> {
    const witnesses = await this.relations('in', tables, [
      AssociationKinds.SqlDatabase.ContainsSchemaObject,
      AssociationKinds.SqlDatabase.DefinesSchemaObject,
    ]);
    const owners = await this.load(witnesses.map(({ sourceId }) => sourceId));
    const namespaces = owners.filter(
      ({ kind }) => kind === RecordKinds.SqlDatabase.SchemaNamespace,
    );
    const allocations = await this.relations(
      'in',
      namespaces.map(({ id }) => id),
      [AssociationKinds.SqlDatabase.ContainsSchemaNamespace],
    );
    await this.load(allocations.map(({ sourceId }) => sourceId));
  }

  public async load(ids: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const missing = [...new Set(ids)].filter((id) => !this.records.has(id)).sort();
    if (missing.length > 0) this.add(await this.reader.records(missing));
    return ids.map((id) => this.record(id));
  }

  public record(id: string): SirRecord {
    const value = this.records.get(CanonicalIdentity.decodeRecordId(id));
    if (value === undefined) throw new StructureReadError('unavailable');
    return value;
  }

  public add(records: readonly SirRecord[]): void {
    this.#control.charge('items', records.length);
    for (const record of records) this.records.set(record.id, record);
  }

  public async roots(owners: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const roots = await this.reader.callableRoots(owners);
    this.add(roots);
    return roots;
  }

  public async invocations(callers: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const calls = await this.reader.callSites(callers);
    await this.invocationPremises(calls);
    return calls;
  }

  /** Both traversal directions need the same written references, bindings and lexical path. */
  public async invocationPremises(calls: readonly SirRecord[]): Promise<void> {
    this.add(calls);
    await this.#callTargets(calls);
    let children = calls;
    const visited = new Set<RecordId>();
    while (children.length > 0) {
      const parents = children.flatMap((record) => {
        if (
          !('placement' in record) ||
          record.placement?.kind !== 'child' ||
          visited.has(record.placement.parentId)
        )
          return [];
        visited.add(record.placement.parentId);
        return [record.placement.parentId];
      });
      children = await this.load(parents);
    }
    const qualifierIds = calls.flatMap((call) => {
      if (call.kind !== RecordKinds.CallSite) return [];
      const path = ProjectionRelations.callPath(call, this.records);
      return path === undefined ? [] : ProjectionRelations.qualifiers(path);
    });
    await this.load(qualifierIds.map((id) => CanonicalIdentity.decodeRecordId(id)));
  }

  public async modulePaths(written: readonly SirRecord[]): Promise<void> {
    this.add(written);
    let resolutions = await this.reader.moduleResolutions(written.map(({ id }) => id));
    const seen = new Set<RecordId>();
    while (resolutions.length > 0) {
      this.add(resolutions);
      const continuation = new Set<RecordId>();
      const references = resolutions.flatMap((record) => {
        if (record.kind !== RecordKinds.ModuleReferenceResolution)
          throw new StructureReadError('unavailable');
        seen.add(record.id);
        const { referenceId, locatedModuleId, nextResolutionId } = record;
        if (nextResolutionId !== undefined) continuation.add(nextResolutionId);
        return locatedModuleId === undefined ? [referenceId] : [referenceId, locatedModuleId];
      });
      await this.load(references);
      resolutions = await this.load([...continuation].filter((id) => !seen.has(id)));
    }
  }

  public async modules(owners: readonly RecordId[]): Promise<void> {
    const written = await this.reader.moduleReferences(owners);
    await this.modulePaths(written);
    const uses = await this.reader.componentUses(written.map(({ id }) => id));
    if (uses.length === 0) return;
    this.add(uses);
    const targets = await this.load(uses.flatMap(ProjectionComponentUses.links));
    const premises = await this.load(targets.flatMap(ProjectionComponentUses.links));
    const issuing = await this.load(owners);
    const related = new Set(
      targets.flatMap((record) =>
        record.kind === RecordKinds.ModuleReferenceResolution
          ? (ProjectionRelations.modulePath(record, this.records)?.orderedWitness ?? [])
          : [],
      ),
    );
    await this.load(
      [...issuing, ...premises, ...[...related].map((id) => this.record(id))].flatMap((record) => [
        ...record.evidenceIds,
        ...(record.kind === RecordKinds.Application
          ? (record.facets ?? [])
              .filter(({ kind }) => kind === FacetKinds.Backend.HttpBackendApplication)
              .flatMap(({ evidenceIds }) => evidenceIds)
          : []),
      ]),
    );
  }

  public async workflowDefinitions(): Promise<readonly SirRecord[]> {
    const definitions = await this.reader.workflowDefinitions();
    this.add(definitions);
    await this.load(definitions.flatMap(({ evidenceIds }) => evidenceIds));
    return definitions;
  }

  public async workflow(root: SirRecord): Promise<readonly RecordId[]> {
    const revision = this.reader.snapshot.sourceRevisionId;
    await this.load([revision]);
    this.coverageSubjects.add(revision);
    if (root.kind === RecordKinds.System) {
      const definitions = (await this.workflowDefinitions()).map(({ id }) => id);
      const entries = await this.reader.workflowEntries(definitions);
      this.add(entries);
      await this.workflowDetails([...definitions, ...entries.map(({ id }) => id)]);
      return [root.id, ...definitions];
    }
    if (root.kind !== RecordKinds.WorkflowDefinition)
      throw new StructureReadError('invalid-selection');
    const entries = await this.reader.workflowEntries([root.id]);
    this.add(entries);
    const premises = await this.workflowDetails([root.id, ...entries.map(({ id }) => id)]);
    await this.roots(
      premises.flatMap((record) => (record.kind === RecordKinds.Callable ? [record.id] : [])),
    );
    return [root.id, ...entries.map(({ id }) => id)];
  }

  public async workflowDetails(ids: readonly RecordId[]): Promise<readonly SirRecord[]> {
    const visited = new Map<RecordId, SirRecord>();
    let remaining = [...new Set(ids)];
    while (remaining.length > 0) {
      const batch = await this.load(remaining);
      for (const record of batch) visited.set(record.id, record);
      remaining = [
        ...new Set(batch.flatMap((record) => WorkflowProjectionPremises.links(record))),
      ].filter((id) => !visited.has(id));
    }
    const assessments = [...visited.values()].filter(
      ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    if (assessments.length > 0) {
      await StructureHttpClosure.assessments(this, this.reader, assessments);
      return [...this.records.values()];
    }
    return [...visited.values()];
  }

  public async route(steps: readonly RouteStep[]): Promise<void> {
    if (steps.length === 0) return;
    const ids = [...new Set(steps.flatMap(({ fromId, toId }) => [fromId, toId]))].map((id) =>
      CanonicalIdentity.decodeRecordId(id),
    );
    this.add(await this.reader.records(ids));
    if (ids.some((id) => !this.records.has(id))) throw new StructureReadError('invalid-selection');
    const sources = (kind: RouteStep['kind']) =>
      steps.flatMap((step) =>
        step.kind === kind ? [CanonicalIdentity.decodeRecordId(step.fromId)] : [],
      );
    const targets = (kind: RouteStep['kind']) =>
      steps.flatMap((step) =>
        step.kind === kind ? [CanonicalIdentity.decodeRecordId(step.toId)] : [],
      );
    await this.relations(
      'out',
      sources('structure'),
      ProjectionNavigation.membershipKinds('structure', 'implementation'),
      targets('structure'),
    );
    await this.relations(
      'out',
      sources('capabilities'),
      [AssociationKinds.ExposesOperation],
      targets('capabilities'),
    );
    await this.relations(
      'out',
      sources('implementations'),
      [AssociationKinds.ImplementedBy],
      targets('implementations'),
    );
    await this.relations(
      'out',
      sources('referenced-target'),
      [AssociationKinds.DependsOn, AssociationKinds.ImplementedBy],
      targets('referenced-target'),
    );
    await this.roots(sources('body'));
    await this.#callTargets(sources('referenced-target').map((id) => this.record(id)));
    await this.load(
      targets('workflow').flatMap((id) => {
        const record = this.record(id);
        return record.kind === RecordKinds.WorkflowDefinition ? record.evidenceIds : [];
      }),
    );
  }

  public async executable(
    anchor: SirRecord,
    lens: ProjectionRequest['scope']['lens'],
  ): Promise<readonly RecordId[]> {
    const root =
      anchor.kind === RecordKinds.Callable && (lens === 'body' || lens === 'referenced-target')
        ? (await this.roots([anchor.id])).find(
            (record) =>
              'placement' in record &&
              record.placement?.kind === 'root' &&
              record.ownerId === anchor.id,
          )
        : anchor;
    if (root === undefined || !('placement' in root) || root.placement === undefined)
      throw new StructureReadError('invalid-selection');

    const members = new Set<RecordId>([root.id]);
    let parents: readonly RecordId[] = [root.id];
    while (parents.length > 0) {
      const rows = await this.reader.executableChildren(parents);
      this.add(rows);
      parents = rows.flatMap((record) => {
        if (record.kind === RecordKinds.BehaviorGroup || members.has(record.id)) return [];
        members.add(record.id);
        return 'placement' in record ? [record.id] : [];
      });
    }
    const records = [...members].map((id) => this.record(id));
    const transitions = await this.reader.transitions([...members].sort());
    this.add(transitions);
    // Lexical decisions qualify calls even when the transitions test individual
    // operands, or the decision has no reachable incoming transition.
    await this.load([
      ...records.flatMap((record) =>
        record.kind === RecordKinds.Decision && record.guardId ? [record.guardId] : [],
      ),
      ...transitions.flatMap((record) =>
        record.kind === RecordKinds.ControlFlowTransition
          ? [
              record.sourceId,
              record.targetId,
              ...(record.guardId === undefined ? [] : [record.guardId]),
              ...(record.cleanup === undefined ? [] : [record.cleanup.boundaryId]),
            ]
          : [],
      ),
    ]);
    await this.#callTargets(records);
    return [...members];
  }

  async #callTargets(records: readonly SirRecord[]): Promise<void> {
    const references = await this.load(
      records.flatMap((record) =>
        record.kind === RecordKinds.CallSite
          ? [record.targetReferenceId, ...record.applicableBindingIds]
          : [],
      ),
    );
    const targetIds = references.flatMap((record) =>
      record.kind === RecordKinds.TargetBinding ? [record.callableId] : [],
    );
    await this.load(targetIds);
    await this.roots(targetIds);
  }

  public async relations(
    direction: StructureAssociationLookup['direction'],
    endpointIds: readonly RecordId[],
    kinds: readonly Association['kind'][],
    oppositeIds?: readonly RecordId[],
  ): Promise<readonly Association[]> {
    if (endpointIds.length === 0) return [];
    const found = await this.reader.associations({
      direction,
      endpointIds,
      kinds,
      ...(oppositeIds === undefined ? {} : { oppositeIds }),
    });
    const endpoints = new Set(endpointIds);
    const opposite = oppositeIds === undefined ? undefined : new Set(oppositeIds);
    this.#control.charge('items', found.length);
    for (const relation of found) {
      const endpoint = direction === 'out' ? relation.sourceId : relation.targetId;
      if (
        !endpoints.has(endpoint) ||
        (opposite !== undefined &&
          !opposite.has(direction === 'out' ? relation.targetId : relation.sourceId)) ||
        !kinds.includes(relation.kind) ||
        relation.id !==
          CanonicalIdentity.associationId(relation.kind, relation.sourceId, relation.targetId)
      )
        throw new StructureReadError('unavailable');
      this.associations.set(relation.id, relation);
    }
    return found;
  }

  public navigationInput(): Pick<StructureFactSet, 'records' | 'associations'> & {
    readonly sourceRevisionId: RecordId<typeof RecordKinds.SourceRevision>;
  } {
    return {
      records: [...this.records.values()],
      associations: [...this.associations.values()],
      sourceRevisionId: this.reader.snapshot.sourceRevisionId,
    };
  }
}
