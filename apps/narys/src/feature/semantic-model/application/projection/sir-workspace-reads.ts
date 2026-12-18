import type { ProjectionRequest, ProjectionScene } from '@narys/projection/model';
import {
  scopedProjectionVersion,
  type IssuedScopeBinding,
  type ProjectionTransportVersion,
  type ProjectionInspectionRequest,
  type ProjectionInspectionResponse,
  type ScopedExactScene,
  type ScopedContributionPageRequest,
  type ScopedContributionPageResponse,
  type ScopedInspectorRequest,
  type ScopedInspectorResponse,
  type ScopedProjectionRequest,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import type { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '@narys/projection/policy-pins.json';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import registry from '@narys/projection/mapping-registry.json';
import type {
  EvidenceLocation,
  InspectorRequest,
  InspectorResponse,
} from '@narys/projection/inspector-model';
import type { RecordId, Record_SourceRevision, SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  StructureReadError,
  VerifiedMemberPrefix,
  VerifiedStructureFacts,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureReadResult,
  type StructureReadSnapshot,
} from '@narys/projection/structural-projection-read';
import type { VerifiedSirSeal } from '@narys/shared/workspace-publication';
import type { AccessGrant } from '@narys/shared/architecture';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import type { SelectedInterpretation } from '@narys/projection/workspace-inspection-provenance';
import {
  SourceBindingPolicy,
  type SourceBindingPolicyId,
} from '@narys/semantic-model/domain/source-binding-policy';
import {
  ArchitectureOverview,
  type OverviewPage,
  type OverviewQuery,
  type ProjectionInventory,
  ProjectionContextError,
  ProjectionScopeError,
  SirProjection,
} from '@narys/projection/engine';
import { z } from 'zod';
import type {
  ArchitecturePairPreview,
  ArchitecturePairReference,
} from '@narys/semantic-model/domain/architecture-comparison';
import type { RetainedSourceExcerpt } from '@narys/semantic-model/domain/source-evidence';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import {
  sirComparisonSide,
  SirViewHandles,
  type SirComparisonSide,
  type SirViewIdentity,
} from './sir-view-handles';
import { ScopedReadTrace, scopedReadPhase as phase } from './scoped-read-trace';

/** Queries an immutable snapshot and resolves only server-issued requests within its workspace. */
export interface SirSceneReader {
  active?(
    workspaceId: string,
  ): ReadableSirSnapshot | undefined | Promise<ReadableSirSnapshot | undefined>;
  initialStatus?(
    workspaceId: string,
    repositoryId: string,
  ): 'queued' | 'failed' | undefined | Promise<'queued' | 'failed' | undefined>;
  find(
    workspaceId: string,
    id: SnapshotId,
  ): ReadableSirSnapshot | undefined | Promise<ReadableSirSnapshot | undefined>;
  rememberScene(
    workspaceId: string,
    id: SnapshotId,
    sceneId: string,
    request: ProjectionRequest,
  ): void | Promise<void>;
  sceneRequest(workspaceId: string, id: SnapshotId, sceneId: string): unknown;
  comparisons?(workspaceId: string): unknown;
}

/** Identifies the exact production seal and all source origins that authorize the read. */
export interface ScopedStructureTarget {
  readonly seal: VerifiedSirSeal;
  readonly snapshot: StructureReadSnapshot;
  readonly origins: readonly Record_SourceRevision[];
}

/** Identifies the legacy-compatible entry choice without restoring the sealed payload. */
export interface ScopedInitialProjection {
  readonly snapshotId: SnapshotId;
  readonly root?: {
    readonly recordId: RecordId;
    readonly lens: 'structure' | 'capabilities' | 'behaviour';
  };
}

type InitialSceneEntry = Pick<ProjectionRequest['scope'], 'anchor' | 'lens' | 'perspective'> & {
  readonly mode: ProjectionRequest['mode'];
};

/** Provides one scoped canonical read view and an exact server-issued scene binding. */
export interface ScopedStructureStore {
  /** Selects only the active production identity. The scoped read still verifies its seal. */
  activeSnapshotId?(
    workspaceId: string,
    control: StructureReadControl,
  ): Promise<StructureReadResult<SnapshotId>>;
  /** Selects a witnessed initial record or identifies a snapshot that needs an inventory. */
  initialAnchor?(
    workspaceId: string,
    snapshotId: SnapshotId | undefined,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ScopedInitialProjection>>;
  /** Loads one retained excerpt from the already authorized, still-current sealed view. */
  retainedExcerpt?(
    target: ScopedStructureTarget,
    location: EvidenceLocation,
    control: StructureReadControl,
  ): Promise<StructureReadResult<RetainedSourceExcerpt | undefined>>;
  /** Retrieves only the immutable identifiers needed to authorize both comparison sides. */
  architecturePair?(
    workspaceId: string,
    pairId: string | undefined,
    control: StructureReadControl,
    selection?: 'latest' | 'correction',
  ): Promise<StructureReadResult<ArchitecturePairReference>>;
  /** Returns the bounded review view after the application has authorized both exact sides. */
  architecturePreview?(
    workspaceId: string,
    pair: ArchitecturePairReference,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ArchitecturePairPreview>>;
  /** Resolves proof and the complete origin set before the application authorizes them. */
  resolve(
    workspaceId: string,
    snapshotId: SnapshotId,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ScopedStructureTarget>>;
  /** Rechecks the same seal and origin set inside the scoped read transaction. */
  read<Value>(
    target: ScopedStructureTarget,
    control: StructureReadControl,
    read: (reader: StructureFactsReader) => Promise<StructureReadResult<Value>>,
  ): Promise<StructureReadResult<Value>>;
  /** Reads the recorded request for an exact issued scene. */
  issuedRequest(
    workspaceId: string,
    snapshotId: SnapshotId,
    sceneId: string,
    control: StructureReadControl,
  ): Promise<StructureReadResult<unknown>>;
  /** Records the verified scene request against its exact seal. */
  rememberIssued(
    target: ScopedStructureTarget,
    scene: { readonly sceneId: string; readonly request: unknown },
    control: StructureReadControl,
  ): Promise<StructureReadResult<void>>;
}

/** Decodes canonical projection contracts at the boundary without reinterpreting their meaning. */
export interface SirSceneContract {
  projectionRequest(input: unknown): ProjectionRequest;
  scene(input: unknown): ProjectionScene;
  inspection(input: InspectorResponse): InspectorResponse;
}

/** Performs a current independent dependency access check before disclosing a snapshot. */
export type DependencyReadGrant = (origin: SourceOrigin) => Promise<boolean>;

/** Metadata for the selected overview, outside the immutable projection wire body. */
export interface WorkspaceInspectionProvenance extends SelectedInterpretation {
  readonly policy: SourceBindingPolicyId;
}

/** Supplies the shared request deadline and current grant check for each exact origin. */
export interface ScopedStructureAccess {
  readonly control: StructureReadControl;
  readonly authorize: (origin: SourceOrigin) => Promise<number | undefined>;
  readonly now: () => number;
}

type ScopedEntryRead = {
  readonly wire: ScopedProjectionWire;
  readonly access: ScopedStructureAccess;
  readonly comparison?: SirComparisonSide;
};

// A due provider check can repeat the live session and role reads and store one verification.
const authorizationLookupsPerOrigin = 8;
const prefixReserve = { statements: 40, rows: 2500, bytes: 2 * 1024 * 1024, items: 4000 };

const scopedResultRecord = z.strictObject({
  kind: z.enum(['exact-scope', 'limited-scope']),
  request: z.unknown(),
  viewDigest: z.string().regex(/^[a-f0-9]{64}$/),
  cursor: z.string().min(1).max(4096).optional(),
  next: z.string().min(1).max(4096).optional(),
  comparison: sirComparisonSide.optional(),
});

type ScopedResultRecord = z.infer<typeof scopedResultRecord>;

interface ScopedViewProgress {
  readonly cursor: string;
  readonly expiresAt: number;
  readonly completeness: SirViewIdentity['completeness'];
}

type ScopedViewBody =
  | Omit<
      Extract<ScopedProjectionResult, { kind: 'exact' }>,
      keyof IssuedScopeBinding | 'continuation'
    >
  | Omit<
      Extract<ScopedProjectionResult, { kind: 'limited' }>,
      keyof IssuedScopeBinding | 'continuation'
    >;

interface ScopedViewRead {
  readonly body: ScopedViewBody;
  readonly scopeId: string;
  readonly next?: string;
}

type ScopedInspectionRead =
  | { readonly kind: 'contributions'; readonly response: ScopedContributionPageResponse }
  | {
      readonly kind: 'selection';
      readonly projector: SirProjection;
      readonly selection: VerifiedStructureSelection;
      readonly request: ProjectionInspectionRequest<typeof scopedProjectionVersion>;
      readonly contributionId?: string;
      readonly admissionPolicy?: SourceBindingPolicyId;
    };

type ScopedSelectionRequest =
  | ScopedContributionPageRequest
  | (ProjectionInspectionRequest<typeof scopedProjectionVersion> & {
      readonly contributionId?: string;
    });

/** Reads the exact cited file, with an optional scoped byte and time budget. */
export type SirEvidenceRead = (
  location: EvidenceLocation,
  control?: StructureReadControl,
) => Promise<Uint8Array | 'too-large' | undefined>;

/** Resolves projection and inspector reads using a current workspace authorization grant. */
export class SirWorkspaceReads {
  readonly #contract: SirSceneContract;
  readonly #reader: SirSceneReader;
  readonly #cursorSecret: string | undefined;
  readonly #inventory:
    | ((
        access: AccessGrant,
        revision: string,
        control?: StructureReadControl,
      ) => Promise<ProjectionInventory | undefined>)
    | undefined;
  readonly #structure: ScopedStructureStore | undefined;

  public constructor(
    contract: SirSceneContract,
    reader: SirSceneReader,
    cursorSecret?: string,
    inventory?: (
      access: AccessGrant,
      revision: string,
      control?: StructureReadControl,
    ) => Promise<ProjectionInventory | undefined>,
    structure?: ScopedStructureStore,
  ) {
    this.#contract = contract;
    this.#reader = reader;
    this.#cursorSecret = cursorSecret;
    this.#inventory = inventory;
    this.#structure = structure;
  }

  /** Indicates whether the server selected the opt-in PostgreSQL reader. */
  public get scopedStructureEnabled(): boolean {
    return this.#structure !== undefined;
  }

  /** Opens a bounded page and checks every contributing repository again before disclosure. */
  public async overview(
    access: AccessGrant,
    request: Pick<OverviewQuery, 'scope' | 'cursor'> & Partial<Pick<OverviewQuery, 'snapshotId'>>,
    scoped: ScopedStructureAccess,
  ): Promise<OverviewPage | undefined> {
    const store = this.#structure;
    const cursorSecret = this.#cursorSecret;
    if (!store?.activeSnapshotId || !cursorSecret) return undefined;
    const { workspaceId } = access;
    const { scope } = request;
    const snapshotId =
      request.snapshotId ??
      this.#scopedValue(await store.activeSnapshotId(workspaceId, scoped.control));
    if (!snapshotId) return undefined;
    const target = this.#scopedValue(await this.#scopedTarget(store, access, snapshotId, scoped));
    if (!target) return undefined;
    const origins = target.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(scoped, origins.length, 1);
    const page = await store.read(target, control, (reader) =>
      ArchitectureOverview.read(
        reader,
        {
          ...request,
          snapshotId,
          context: { kind: 'contextless' },
          limit: ['overview', 'modules', 'structure'].includes(scope.kind) ? 9 : 4,
        },
        control,
        { workspaceId, cursorSecret },
      ),
    );
    if (!(await this.#authorizeOrigins(origins, scoped))) return undefined;
    return this.#scopedValue(page);
  }

  /** Returns a schema-checked scene and records its input for later inspection. */
  public async project(
    access: AccessGrant,
    request: ProjectionRequest,
    dependencyRead?: DependencyReadGrant,
    scopedAccess?: ScopedStructureAccess,
  ): Promise<ProjectionScene | undefined> {
    if (
      this.#structure !== undefined &&
      scopedAccess !== undefined &&
      VerifiedStructureFacts.supportsRequest(request)
    ) {
      const result = await this.#projectStructure(this.#structure, access, request, scopedAccess);
      if (result.kind === 'ready' || result.reason !== 'outside-pilot')
        return this.#scopedValue(result);
    }
    const snapshot = await this.#snapshot(access, request.scope.snapshotId);
    if (snapshot === undefined) return undefined;
    if (!(await this.#authorizedDependencies(snapshot, dependencyRead))) return undefined;
    const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision) return undefined;
    const origins = [this.#origin(revision), ...this.#dependencies(snapshot)];
    return this.#materialize(
      access,
      snapshot,
      request,
      await this.#loadInventory(access, snapshot, request),
      scopedAccess === undefined ? undefined : () => this.#authorizeOrigins(origins, scopedAccess),
    );
  }

  /** Issues a bounded and currently authorized result with its observed completeness. */
  public async projectScoped(
    access: AccessGrant,
    input: ScopedProjectionRequest,
    wire: ScopedProjectionWire,
    scopedAccess: ScopedStructureAccess,
  ): Promise<ScopedProjectionResult | undefined> {
    return this.#projectInScope(access, input, wire, scopedAccess);
  }

  async #projectInScope(
    access: AccessGrant,
    input: ScopedProjectionRequest,
    wire: ScopedProjectionWire,
    scopedAccess: ScopedStructureAccess,
    comparison?: SirComparisonSide,
    inventory?: ProjectionInventory,
  ): Promise<ScopedProjectionResult | undefined> {
    const store = this.#structure;
    const cursorSecret = this.#cursorSecret;
    if (store === undefined || cursorSecret === undefined) return undefined;
    const { continuation, ...request } = input;
    const snapshotId = CanonicalIdentity.decodeSnapshotId(request.scope.snapshotId);
    const resolved = await this.#scopedTarget(store, access, snapshotId, scopedAccess);
    if (resolved.kind !== 'ready') return this.#scopedValue(resolved);
    const target = resolved.value;
    const origins = target.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(scopedAccess, origins.length, 2);
    const handles = this.#viewHandles(access, cursorSecret);
    const progress =
      continuation === undefined
        ? undefined
        : await this.#continuation(
            store,
            target,
            request,
            continuation,
            handles,
            scopedAccess.now(),
            control,
            comparison,
          );
    if (continuation !== undefined && progress === undefined) return undefined;
    const projected = await this.#readScopedView(
      store,
      target,
      access,
      request,
      wire,
      control,
      progress,
      inventory,
    );
    if (
      !(await this.#authorizeOrigins(origins, scopedAccess)) ||
      (progress !== undefined && scopedAccess.now() >= progress.expiresAt)
    )
      return undefined;
    if (projected.kind !== 'ready')
      return this.#scopedValue(
        projected.reason === 'outside-pilot'
          ? { kind: 'failed', reason: 'invalid-selection' }
          : projected,
      );

    const { body, next, scopeId } = projected.value;
    const cursor = progress?.cursor;
    const record = {
      kind: body.kind === 'exact' ? 'exact-scope' : 'limited-scope',
      request,
      viewDigest: this.#viewDigest(body.kind === 'exact' ? body.view : body),
      ...(next === undefined ? {} : { next }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(comparison === undefined ? {} : { comparison }),
    } as const satisfies ScopedResultRecord;
    const resultId = this.#resultId(target.seal, record);
    const remembered = await store.rememberIssued(
      target,
      { sceneId: resultId, request: record },
      this.#semanticWork(scopedAccess, origins.length, 1),
    );
    if (
      !(await this.#authorizeOrigins(origins, scopedAccess)) ||
      (progress !== undefined && scopedAccess.now() >= progress.expiresAt)
    )
      return undefined;
    if (remembered.kind !== 'ready') return this.#scopedValue(remembered);
    const binding: SirViewIdentity = {
      workspaceId: access.workspaceId,
      snapshotId,
      payloadVersion: target.seal.payloadVersion,
      scopeId,
      resultId,
      completeness: body.kind,
      ...(comparison === undefined ? {} : { comparison }),
    };
    const now = scopedAccess.now();
    const issued = handles.issue('inspect', binding, now);
    return wire.result({
      ...body,
      schemaVersion: scopedProjectionVersion,
      scopeId,
      resultId,
      resultHandle: issued.handle,
      expiresAt: issued.expiresAt,
      ...(next === undefined
        ? {}
        : { continuation: handles.issue('continue', binding, now).handle }),
    });
  }

  async #readScopedView(
    store: ScopedStructureStore,
    target: ScopedStructureTarget,
    access: AccessGrant,
    request: ScopedProjectionRequest,
    wire: ScopedProjectionWire,
    control: StructureReadControl,
    progress: ScopedViewProgress | undefined,
    inventory?: ProjectionInventory,
  ): Promise<StructureReadResult<ScopedViewRead>> {
    const pinned = await this.#requestInventory(access, target, request, control, inventory);
    if (pinned.kind !== 'ready') return pinned;
    const canProducePrefix = VerifiedMemberPrefix.supportsRequest(request);
    if (progress?.completeness !== 'limited') {
      const exact =
        canProducePrefix && progress === undefined
          ? ScopedReadTrace.reserve(control, prefixReserve)
          : control;
      const projected = await store.read(
        target,
        exact,
        async (reader) =>
          await this.#scopedScene(
            reader,
            access,
            request,
            wire,
            exact,
            progress?.cursor,
            pinned.value,
          ),
      );
      if (projected.kind === 'ready') {
        const { view, next } = this.#scopedView(projected.value.scene);
        return {
          kind: 'ready',
          value: {
            body: { kind: 'exact', view },
            scopeId: view.scopeId,
            ...(next === undefined ? {} : { next }),
          },
        };
      }
      if (projected.reason !== 'reader-limit' || !canProducePrefix || progress !== undefined)
        return projected;
    }
    return store.read(target, control, async (reader) => {
      const prefix = await ScopedReadTrace.measureAsync(control, phase.semanticRead, () =>
        VerifiedMemberPrefix.collect(reader, request, control, progress?.cursor),
      );
      if (prefix.kind !== 'ready') return prefix;
      const { entries, next, scopeId } = prefix.value;
      const body = {
        kind: 'limited',
        request,
        entries,
        extent: 'unmeasured',
        reason: 'reader-limit',
      } as const;
      control.charge('bytes', Buffer.byteLength(JSON.stringify(body)));
      return { kind: 'ready', value: { body, scopeId, ...(next === undefined ? {} : { next }) } };
    });
  }

  /** Reconstructs the exact issued result before disclosing a versioned selection or source. */
  public async inspectScoped(
    access: AccessGrant,
    input: ScopedInspectorRequest,
    wire: ScopedProjectionWire,
    read: SirEvidenceRead,
    scopedAccess: ScopedStructureAccess,
    comparison?: SirComparisonSide,
    onProvenance?: (provenance: WorkspaceInspectionProvenance) => void,
  ): Promise<ScopedInspectorResponse | undefined> {
    const store = this.#structure;
    const cursorSecret = this.#cursorSecret;
    if (store === undefined || cursorSecret === undefined) return undefined;
    const { resultHandle, ...selectionRequest } = input;
    const binding = this.#viewHandles(access, cursorSecret).verify(
      'inspect',
      access.workspaceId,
      resultHandle,
      scopedAccess.now(),
    );
    if (
      binding?.snapshotId !== input.snapshotId ||
      binding.completeness !== 'exact' ||
      !this.#sameComparison(binding.comparison, comparison)
    )
      return undefined;
    const readSelection = () =>
      this.#inspectBound(
        store,
        access,
        selectionRequest,
        wire,
        read,
        scopedAccess,
        binding,
        onProvenance,
      );
    if (comparison === undefined) return readSelection();
    return this.#withArchitecturePair(access, comparison.pairId, scopedAccess, (pair) =>
      pair[comparison.side] === binding.snapshotId ? readSelection() : Promise.resolve(undefined),
    );
  }

  async #inspectBound(
    store: ScopedStructureStore,
    access: AccessGrant,
    selectionRequest: ScopedSelectionRequest,
    wire: ScopedProjectionWire,
    read: SirEvidenceRead,
    scopedAccess: ScopedStructureAccess,
    binding: SirViewIdentity & { readonly expiresAt: number },
    onProvenance?: (provenance: WorkspaceInspectionProvenance) => void,
  ): Promise<ScopedInspectorResponse | undefined> {
    const resolved = await this.#scopedTarget(store, access, binding.snapshotId, scopedAccess);
    if (resolved.kind !== 'ready') return undefined;
    const target = resolved.value;
    const origins = target.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(
      scopedAccess,
      origins.length,
      selectionRequest.section === 'source' ? 2 : 1,
    );
    const record = await this.#scopedRecord(store, target, binding, control);
    if (record === undefined) return undefined;
    const projection = wire.request(record.request);
    const pinned = await this.#requestInventory(access, target, projection, control);
    const selected =
      pinned.kind !== 'ready'
        ? pinned
        : await store.read<ScopedInspectionRead>(target, control, async (reader) => {
            const projected = await this.#scopedScene(
              reader,
              access,
              projection,
              wire,
              control,
              record.cursor,
              pinned.value,
            );
            if (projected.kind !== 'ready') return projected;
            const { projector, verified, scene } = projected.value;
            const { view } = this.#scopedView(scene);
            if (binding.scopeId !== view.scopeId || this.#viewDigest(view) !== record.viewDigest)
              return { kind: 'failed', reason: 'unavailable' };
            if (selectionRequest.section === 'contributions') {
              const contributions = projector.contributions(selectionRequest.selection.id);
              if (contributions === undefined)
                return { kind: 'failed', reason: 'invalid-selection' };
              const response = SirInspector.contributionPage(view, selectionRequest, contributions);
              control.charge('bytes', Buffer.byteLength(JSON.stringify(response)));
              return { kind: 'ready', value: { kind: 'contributions', response } };
            }
            const { contributionId, ...request } = selectionRequest;
            const inspected =
              contributionId === undefined
                ? view
                : this.#contributionSelection(view, projector, request.selection, contributionId);
            if (inspected === undefined) return { kind: 'failed', reason: 'invalid-selection' };
            const selection = await ScopedReadTrace.measureAsync(control, phase.semanticRead, () =>
              VerifiedStructureSelection.collect(
                reader,
                verified,
                inspected,
                request,
                control,
                record.cursor,
              ),
            );
            if (selection.kind !== 'ready') return selection;
            const admissionPolicy =
              request.section === 'overview' && onProvenance !== undefined
                ? ((await reader.sourceBindingPolicy?.()) ?? 'unknown')
                : undefined;
            return {
              kind: 'ready',
              value: {
                kind: 'selection',
                projector,
                selection: selection.value,
                request,
                ...(contributionId === undefined ? {} : { contributionId }),
                ...(admissionPolicy === undefined ? {} : { admissionPolicy }),
              },
            };
          });
    if (selected.kind !== 'ready') {
      return (await this.#authorizeOrigins(origins, scopedAccess)) &&
        scopedAccess.now() < binding.expiresAt
        ? this.#scopedValue(selected)
        : undefined;
    }
    if (selected.value.kind === 'contributions') {
      return (await this.#authorizeOrigins(origins, scopedAccess)) &&
        scopedAccess.now() < binding.expiresAt
        ? wire.inspection({ ...selected.value.response, resultId: binding.resultId })
        : undefined;
    }
    const primary = target.origins.find(({ id }) => id === target.snapshot.sourceRevisionId);
    if (primary === undefined) return undefined;
    const dependencies = target.origins
      .filter(({ id }) => id !== primary.id)
      .map((origin) => this.#origin(origin));
    const { projector, selection, request, contributionId, admissionPolicy } = selected.value;
    try {
      let interpretation: SelectedInterpretation = { interpretedLabel: false };
      const inspect = () =>
        this.#inspectEvidence(
          request,
          this.#origin(primary),
          dependencies,
          (evidence) =>
            SirInspector.forStructure(selection, evidence, (set) => projector.members(set)),
          async (location) => {
            if (
              !(await this.#authorizeOrigins(origins, scopedAccess)) ||
              scopedAccess.now() >= binding.expiresAt
            )
              throw new StructureReadError('unavailable');
            return await read(location, control);
          },
          (location) => this.#retainedExcerpt(store, target, location, control),
          (selected) => {
            interpretation = selected;
          },
        );
      const answer =
        request.section === 'source' || request.section === 'evidence'
          ? await ScopedReadTrace.measureAsync(control, phase.evidence, inspect)
          : await inspect();
      const response = wire.inspection({
        ...answer,
        resultId: binding.resultId,
        ...(contributionId === undefined ? {} : { contributionId }),
      });
      control.charge('bytes', Buffer.byteLength(JSON.stringify(response)));
      if (
        !(await this.#authorizeOrigins(origins, scopedAccess)) ||
        scopedAccess.now() >= binding.expiresAt
      )
        return undefined;
      if (admissionPolicy !== undefined)
        onProvenance?.({ policy: admissionPolicy, ...interpretation });
      return response;
    } catch (error) {
      if (
        !(await this.#authorizeOrigins(origins, scopedAccess)) ||
        scopedAccess.now() >= binding.expiresAt
      )
        return undefined;
      throw error;
    }
  }

  #contributionSelection(
    view: ScopedExactScene,
    projector: SirProjection,
    selection: ProjectionInspectionRequest['selection'],
    contributionId: string,
  ): ScopedExactScene | undefined {
    if (view.kind !== 'graph' || selection.kind !== 'edge') return undefined;
    const match = projector.contributions(selection.id)?.find(({ id }) => id === contributionId);
    if (match === undefined) return undefined;
    return {
      ...view,
      edges: view.edges.map((edge) =>
        edge.kind === 'relation' && edge.id === selection.id
          ? { ...edge, contributions: [match.contribution] }
          : edge,
      ),
    };
  }

  async #scopedScene(
    reader: StructureFactsReader,
    access: AccessGrant,
    request: ScopedProjectionRequest,
    wire: ScopedProjectionWire,
    control: StructureReadControl,
    cursor?: string,
    inventory?: ProjectionInventory,
  ): Promise<
    StructureReadResult<{
      readonly projector: SirProjection;
      readonly verified: VerifiedStructureFacts;
      readonly scene: ScopedExactScene;
    }>
  > {
    const verified = await ScopedReadTrace.measureAsync(control, phase.semanticRead, () =>
      VerifiedStructureFacts.collect(reader, request, control),
    );
    if (verified.kind !== 'ready') return verified;
    const projector = SirProjection.forScopedRequest(
      verified.value,
      request,
      'admitted',
      this.#paging(access),
      inventory,
      cursor,
    );
    let scene: ScopedExactScene;
    try {
      const candidate = ScopedReadTrace.measure(control, phase.projection, () =>
        projector.scene(request),
      );
      scene = ScopedReadTrace.measure(control, phase.validation, () => wire.scene(candidate));
    } catch (error) {
      if (error instanceof ProjectionContextError) return { kind: 'failed', reason: error.reason };
      if (error instanceof ProjectionScopeError)
        return { kind: 'failed', reason: 'invalid-selection' };
      throw error;
    }
    control.charge('bytes', Buffer.byteLength(JSON.stringify(scene)));
    return { kind: 'ready', value: { projector, verified: verified.value, scene } };
  }

  async #continuation(
    store: ScopedStructureStore,
    target: ScopedStructureTarget,
    request: ScopedProjectionRequest,
    handle: string,
    handles: SirViewHandles,
    now: number,
    control: StructureReadControl,
    comparison?: SirComparisonSide,
  ): Promise<ScopedViewProgress | undefined> {
    const binding = handles.verify('continue', target.seal.workspaceId, handle, now);
    if (binding === undefined || !this.#sameComparison(binding.comparison, comparison))
      return undefined;
    const record = await this.#scopedRecord(store, target, binding, control);
    if (
      record === undefined ||
      CanonicalIdentity.serialize(record.request, 'preserve') !==
        CanonicalIdentity.serialize(request, 'preserve')
    )
      return undefined;
    return record.next === undefined
      ? undefined
      : { cursor: record.next, expiresAt: binding.expiresAt, completeness: binding.completeness };
  }

  async #scopedRecord(
    store: ScopedStructureStore,
    target: ScopedStructureTarget,
    binding: SirViewIdentity,
    control: StructureReadControl,
  ): Promise<ScopedResultRecord | undefined> {
    if (
      binding.snapshotId !== target.seal.snapshotId ||
      binding.payloadVersion !== target.seal.payloadVersion
    )
      return undefined;
    const stored = await store.issuedRequest(
      binding.workspaceId,
      binding.snapshotId,
      binding.resultId,
      control,
    );
    if (stored.kind !== 'ready') return undefined;
    const record = scopedResultRecord.safeParse(stored.value);
    return record.success &&
      this.#sameComparison(record.data.comparison, binding.comparison) &&
      record.data.kind === (binding.completeness === 'exact' ? 'exact-scope' : 'limited-scope') &&
      this.#resultId(target.seal, record.data) === binding.resultId
      ? record.data
      : undefined;
  }

  #sameComparison(left?: SirComparisonSide, right?: SirComparisonSide): boolean {
    return left?.pairId === right?.pairId && left?.side === right?.side;
  }

  #viewDigest(view: ScopedExactScene | ScopedViewBody): string {
    return CanonicalIdentity.sha256(CanonicalIdentity.serialize(view, 'preserve'));
  }

  #resultId(seal: VerifiedSirSeal, record: ScopedResultRecord): string {
    return (
      'result:' +
      CanonicalIdentity.sha256(
        CanonicalIdentity.serialize(
          [seal.workspaceId, seal.snapshotId, seal.headerDigest, seal.payloadVersion, record],
          'preserve',
        ),
      )
    );
  }

  #scopedView(scene: ScopedExactScene): {
    readonly view: ScopedExactScene;
    readonly next?: string;
  } {
    if (scene.kind !== 'member-list' || scene.page.nextCursor === undefined) return { view: scene };
    const { nextCursor: next, ...page } = scene.page;
    return { view: { ...scene, page }, next };
  }

  /** Opens a witnessed capability or an inventory-backed entry into a repository without one. */
  public async initial(
    access: AccessGrant,
    snapshotId?: string,
    dependencyRead?: DependencyReadGrant,
  ): Promise<ProjectionScene | undefined>;
  public async initial(
    access: AccessGrant,
    snapshotId: string | undefined,
    dependencyRead: DependencyReadGrant | undefined,
    scoped: ScopedEntryRead | undefined,
  ): Promise<ProjectionScene | ScopedProjectionResult | undefined>;
  public async initial(
    access: AccessGrant,
    snapshotId?: string,
    dependencyRead?: DependencyReadGrant,
    scoped?: ScopedEntryRead,
  ): Promise<ProjectionScene | ScopedProjectionResult | undefined> {
    const store = this.#structure;
    if (scoped !== undefined && store?.initialAnchor !== undefined) {
      const findAnchor = store.initialAnchor.bind(store);
      const requested =
        snapshotId === undefined ? undefined : CanonicalIdentity.decodeSnapshotId(snapshotId);
      const candidate = await ScopedReadTrace.measureAsync(
        scoped.access.control,
        phase.snapshotResolution,
        () => findAnchor(access.workspaceId, requested, scoped.access.control),
      );
      if (candidate.kind === 'ready') {
        const { root, snapshotId: pinned } = candidate.value;
        if (root !== undefined) {
          const behaviour = root.lens === 'behaviour';
          const request = this.#initialRequest(pinned, {
            anchor: { kind: 'record', recordId: root.recordId },
            lens: root.lens,
            perspective: behaviour ? 'behaviour' : 'architecture',
            mode: behaviour ? 'control-flow' : 'architecture',
          });
          return this.#projectInScope(
            access,
            this.#versionInitial(request, scoped.wire),
            scoped.wire,
            scoped.access,
            scoped.comparison,
          );
        }
        return this.#initialInventory(store, access, pinned, scoped);
      } else if (candidate.reason !== 'outside-pilot') {
        return this.#scopedValue<never>(candidate);
      }
      if ('publicationGeneration' in access) return undefined;
    }

    const snapshot =
      snapshotId === undefined
        ? await this.#reader.active?.(access.workspaceId)
        : await this.#snapshot(access, snapshotId);
    if (
      snapshot === undefined ||
      !this.#canReadPrimary(snapshot, access) ||
      !(await this.#authorizedDependencies(snapshot, dependencyRead))
    )
      return undefined;
    const systems = snapshot.records.filter(
      ({ kind, semanticDescription }) =>
        kind === RecordKinds.System && Boolean(semanticDescription?.trim()),
    );
    const architecture =
      systems.length === 1 &&
      snapshot.records.some(
        ({ kind, semanticDescription }) =>
          (kind === RecordKinds.Component || kind === RecordKinds.Application) &&
          Boolean(semanticDescription?.trim()),
      )
        ? systems[0]
        : undefined;
    const exposed: ReadonlySet<string> = new Set(
      snapshot.associations.flatMap((relation) =>
        relation.kind === AssociationKinds.ExposesOperation ? [relation.sourceId] : [],
      ),
    );
    const boundaries = snapshot.records.filter(
      ({ id, kind }) =>
        exposed.has(id) &&
        registry.recordKinds[kind].perspectives.some((p) => p === 'architecture'),
    );
    const applications = boundaries.filter((record) => record.kind === RecordKinds.Application);
    const capability =
      applications.length === 1
        ? applications[0]
        : boundaries.length === 1
          ? boundaries[0]
          : undefined;
    const overview = architecture ?? capability;
    const [body, anotherBody] =
      overview === undefined
        ? snapshot.records.filter(
            (record) => record.kind === RecordKinds.Sequence && record.placement?.kind === 'root',
          )
        : [];
    const source = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    const inventory =
      overview === undefined &&
      (body === undefined || anotherBody !== undefined) &&
      source?.kind === RecordKinds.SourceRevision
        ? await this.#inventory?.(access, source.revisionIdentifier)
        : undefined;
    const root = overview ?? body;
    const entry: InitialSceneEntry | undefined =
      inventory === undefined
        ? root === undefined
          ? undefined
          : {
              anchor: { kind: 'record', recordId: root.id },
              lens:
                architecture !== undefined
                  ? 'structure'
                  : overview === undefined
                    ? 'behaviour'
                    : 'capabilities',
              perspective: overview === undefined ? 'behaviour' : 'architecture',
              mode: overview === undefined ? 'control-flow' : 'architecture',
            }
        : {
            anchor: { kind: 'workspace-index', inventoryId: inventory.id },
            lens: 'workspace-index',
            perspective: 'implementation',
            mode: 'membership',
          };
    if (entry === undefined) return undefined;
    const request = this.#initialRequest(snapshot.snapshotId, entry);
    if (
      scoped !== undefined &&
      snapshot.schemaVersion === '0.1.0-draft.4' &&
      request.scope.anchor.kind === 'record'
    ) {
      return this.#projectInScope(
        access,
        this.#versionInitial(request, scoped.wire),
        scoped.wire,
        scoped.access,
        scoped.comparison,
      );
    }
    return this.#materialize(access, snapshot, request, inventory);
  }

  async #initialInventory(
    store: ScopedStructureStore,
    access: AccessGrant,
    snapshotId: SnapshotId,
    scoped: ScopedEntryRead,
  ): Promise<ScopedProjectionResult | undefined> {
    const target = await this.#scopedTarget(store, access, snapshotId, scoped.access);
    if (target.kind !== 'ready') return this.#scopedValue<never>(target);
    const origins = target.value.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(scoped.access, origins.length, 1);
    const inventory = await this.#inventoryForTarget(access, target.value, control);
    if (inventory.kind !== 'ready')
      return (await this.#authorizeOrigins(origins, scoped.access))
        ? this.#scopedValue<never>(inventory)
        : undefined;
    if (inventory.value === undefined) return undefined;
    const request = this.#initialRequest(snapshotId, {
      anchor: { kind: 'workspace-index', inventoryId: inventory.value.id },
      lens: 'workspace-index',
      perspective: 'implementation',
      mode: 'membership',
    });
    return this.#projectInScope(
      access,
      this.#versionInitial(request, scoped.wire),
      scoped.wire,
      scoped.access,
      scoped.comparison,
      inventory.value,
    );
  }

  async #requestInventory(
    access: AccessGrant,
    target: ScopedStructureTarget,
    request: ScopedProjectionRequest,
    control: StructureReadControl,
    inventory?: ProjectionInventory,
  ): Promise<StructureReadResult<ProjectionInventory | undefined>> {
    const { anchor } = request.scope;
    if (anchor.kind !== 'workspace-index') return { kind: 'ready', value: undefined };
    const loaded =
      inventory === undefined
        ? await this.#inventoryForTarget(access, target, control)
        : { kind: 'ready' as const, value: inventory };
    if (loaded.kind !== 'ready') return loaded;
    return loaded.value?.id === anchor.inventoryId
      ? loaded
      : { kind: 'failed', reason: 'unavailable' };
  }

  async #inventoryForTarget(
    access: AccessGrant,
    target: ScopedStructureTarget,
    control: StructureReadControl,
  ): Promise<StructureReadResult<ProjectionInventory | undefined>> {
    const primary = target.origins.find(({ id }) => id === target.snapshot.sourceRevisionId);
    if (primary === undefined) return { kind: 'failed', reason: 'unavailable' };
    try {
      const value = await this.#inventory?.(access, primary.revisionIdentifier, control);
      return { kind: 'ready', value };
    } catch (error) {
      if (error instanceof StructureReadError) return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  #initialRequest(snapshotId: SnapshotId, entry: InitialSceneEntry): ProjectionRequest {
    return this.#contract.projectionRequest({
      schemaVersion: pins.version,
      scope: {
        snapshotId,
        anchor: entry.anchor,
        lens: entry.lens,
        perspective: entry.perspective,
        context: { kind: 'contextless' },
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      detail: 'overview',
      mode: entry.mode,
      budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 80 },
      expandedNodeIds: [],
    });
  }

  #versionInitial(request: ProjectionRequest, wire: ScopedProjectionWire): ScopedProjectionRequest {
    const { cursor, ...original } = request;
    if (cursor !== undefined)
      throw new ProjectionScopeError('Initial scope cannot be a continuation');
    return wire.request({
      ...original,
      schemaVersion: scopedProjectionVersion,
      scope: {
        ...original.scope,
        policyVersion: scopedPins.version,
        policyDigest: scopedPins.policyDigest,
      },
    });
  }

  /** Reports pending or failed initial work without disclosing worker diagnostics. */
  public async initialStatus(access: AccessGrant): Promise<'queued' | 'failed' | undefined> {
    return this.#reader.initialStatus?.(access.workspaceId, access.repositoryId);
  }

  /** Reads comparison results only for an authorized workspace with an active canonical model. */
  public async comparisons(access: AccessGrant): Promise<unknown> {
    const active = await this.#reader.active?.(access.workspaceId);
    return active !== undefined &&
      this.#canReadPrimary(active, access) &&
      this.#dependencies(active).length === 0
      ? this.#reader.comparisons?.(access.workspaceId)
      : undefined;
  }

  /** Reads the immutable comparison only while both exact sides remain authorized. */
  public async architectureComparison(
    access: AccessGrant,
    pairId: string | undefined,
    scoped: ScopedStructureAccess,
    selection: 'latest' | 'correction' = 'latest',
  ): Promise<ArchitecturePairPreview | undefined> {
    return this.#withArchitecturePair(
      access,
      pairId,
      scoped,
      async (pair) => {
        const store = this.#structure;
        const preview = store?.architecturePreview?.bind(store);
        if (preview === undefined) return undefined;
        const read = await ScopedReadTrace.measureAsync(scoped.control, phase.comparison, () =>
          preview(access.workspaceId, pair, scoped.control),
        );
        return this.#scopedValue(read);
      },
      selection,
    );
  }

  /** Opens a particular side through the same current authorization as the comparison. */
  public async architectureComparisonSide(
    access: AccessGrant,
    pairId: string,
    side: 'baseline' | 'target',
    wire: ScopedProjectionWire,
    scoped: ScopedStructureAccess,
  ): Promise<ScopedProjectionResult | undefined> {
    return this.#withArchitecturePair(access, pairId, scoped, async (pair) => {
      const selected = await this.initial(access, pair[side], undefined, {
        wire,
        access: scoped,
        comparison: { pairId, side },
      });
      return selected?.schemaVersion === scopedProjectionVersion ? selected : undefined;
    });
  }

  /** Reopens a scope on an exact comparison side while both sides remain authorized. */
  public async projectComparisonSide(
    access: AccessGrant,
    comparison: SirComparisonSide,
    request: ScopedProjectionRequest,
    wire: ScopedProjectionWire,
    scoped: ScopedStructureAccess,
  ): Promise<ScopedProjectionResult | undefined> {
    return this.#withArchitecturePair(access, comparison.pairId, scoped, (pair) =>
      pair[comparison.side] === request.scope.snapshotId
        ? this.#projectInScope(access, request, wire, scoped, comparison)
        : Promise.resolve(undefined),
    );
  }

  /** Checks the full origin set of an exact snapshot before a public inventory read. */
  public async authorizeExactSnapshot(
    access: AccessGrant,
    snapshotId: string,
    scoped: ScopedStructureAccess,
  ): Promise<boolean> {
    if (this.#structure === undefined) return false;
    const target = await this.#scopedTarget(
      this.#structure,
      access,
      CanonicalIdentity.decodeSnapshotId(snapshotId),
      scoped,
    );
    return target.kind === 'ready';
  }

  async #withArchitecturePair<Value>(
    access: AccessGrant,
    pairId: string | undefined,
    scoped: ScopedStructureAccess,
    readPair: (pair: ArchitecturePairReference) => Promise<Value | undefined>,
    selection: 'latest' | 'correction' = 'latest',
  ): Promise<Value | undefined> {
    const store = this.#structure;
    const readReference = store?.architecturePair?.bind(store);
    if (store === undefined || readReference === undefined) return undefined;
    const candidate = await ScopedReadTrace.measureAsync(scoped.control, phase.comparison, () =>
      readReference(access.workspaceId, pairId, scoped.control, selection),
    );
    const pair = this.#scopedValue(candidate);
    if (pair === undefined || (pairId !== undefined && pair.pairId !== pairId)) return undefined;
    const targets: ScopedStructureTarget[] = [];
    for (const id of new Set([pair.baseline, pair.target])) {
      const side = await this.#scopedTarget(store, access, id, scoped);
      if (side.kind !== 'ready') return undefined;
      targets.push(side.value);
    }
    let value: Value | undefined;
    let failure: { readonly cause: unknown } | undefined;
    try {
      value = await readPair(pair);
    } catch (error) {
      failure = { cause: error };
    }
    if (value === undefined && failure === undefined) return undefined;
    for (const target of targets) {
      const current = await store.read(target, scoped.control, () =>
        Promise.resolve({ kind: 'ready' as const, value: true }),
      );
      if (current.kind !== 'ready') return undefined;
    }
    const origins = new Map(
      targets
        .flatMap((target) => target.origins)
        .map((origin) => [
          CanonicalIdentity.tuple([origin.repositoryIdentifier, origin.revisionIdentifier]),
          this.#origin(origin),
        ]),
    );
    if (!(await this.#authorizeOrigins([...origins.values()], scoped))) return undefined;
    if (failure !== undefined) throw failure.cause;
    return value;
  }

  async #materialize(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    request: ProjectionRequest,
    inventory?: ProjectionInventory,
    authorize?: () => Promise<boolean>,
  ): Promise<ProjectionScene | undefined> {
    let scene: ProjectionScene;
    try {
      scene = this.#contract.scene(this.#projector(access, snapshot, inventory).scene(request));
    } catch (error) {
      if (authorize !== undefined && !(await authorize())) return undefined;
      throw error;
    }
    if (authorize !== undefined && !(await authorize())) return undefined;
    await this.#reader.rememberScene(
      access.workspaceId,
      snapshot.snapshotId,
      scene.sceneId,
      request,
    );
    return authorize === undefined || (await authorize()) ? scene : undefined;
  }

  /** Reconstructs a server-issued scene before evaluating the selected inspector section. */
  public async inspect(
    access: AccessGrant,
    request: InspectorRequest,
    read: SirEvidenceRead,
    dependencyRead?: DependencyReadGrant,
    scopedAccess?: ScopedStructureAccess,
    onProvenance?: (provenance: WorkspaceInspectionProvenance) => void,
  ): Promise<InspectorResponse | undefined> {
    if (this.#structure !== undefined && scopedAccess !== undefined) {
      const issued = await this.#structure.issuedRequest(
        access.workspaceId,
        CanonicalIdentity.decodeSnapshotId(request.snapshotId),
        request.sceneId,
        scopedAccess.control,
      );
      if (issued.kind !== 'ready') return undefined;
      const projection = this.#contract.projectionRequest(issued.value);
      if (VerifiedStructureFacts.supportsRequest(projection)) {
        const result = await this.#inspectStructure(
          this.#structure,
          access,
          request,
          projection,
          read,
          scopedAccess,
          onProvenance,
        );
        if (result.kind === 'ready' || result.reason !== 'outside-pilot')
          return this.#scopedValue(result);
      }
    }
    const snapshot = await this.#snapshot(access, request.snapshotId);
    if (snapshot === undefined) return undefined;
    if (!(await this.#authorizedDependencies(snapshot, dependencyRead))) return undefined;
    const revision = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision) return undefined;
    const primary = this.#origin(revision);
    const dependencies = this.#dependencies(snapshot);
    const authorize =
      scopedAccess === undefined
        ? undefined
        : () => this.#authorizeOrigins([primary, ...dependencies], scopedAccess);
    try {
      const associated = await this.#reader.sceneRequest(
        access.workspaceId,
        snapshot.snapshotId,
        request.sceneId,
      );
      if (associated === undefined) return undefined;
      const projection = this.#contract.projectionRequest(associated);
      const projector = this.#projector(
        access,
        snapshot,
        await this.#loadInventory(access, snapshot, projection),
      );
      const scene = this.#contract.scene(projector.scene(projection));
      let interpretation: SelectedInterpretation = { interpretedLabel: false };
      const result = this.#contract.inspection(
        await this.#inspectEvidence(
          request,
          primary,
          dependencies,
          (evidence) =>
            new SirInspector(snapshot, scene, evidence, (set) => projector.members(set)),
          authorize === undefined
            ? read
            : async (location) => {
                if (!(await authorize())) throw new StructureReadError('unavailable');
                return await read(location);
              },
          undefined,
          (selected) => {
            interpretation = selected;
          },
        ),
      );
      if (authorize !== undefined && !(await authorize())) return undefined;
      if (
        authorize === undefined &&
        request.section === 'source' &&
        !(await this.#authorizedDependencies(snapshot, dependencyRead))
      )
        return undefined;
      if (request.section === 'overview')
        onProvenance?.({
          policy: SourceBindingPolicy.fromRuns(snapshot.provenance.runs),
          ...interpretation,
        });
      return result;
    } catch (error) {
      if (authorize !== undefined && !(await authorize())) return undefined;
      throw error;
    }
  }

  async #projectStructure(
    store: ScopedStructureStore,
    access: AccessGrant,
    request: ProjectionRequest,
    scopedAccess: ScopedStructureAccess,
  ): Promise<StructureReadResult<ProjectionScene>> {
    const snapshotId = CanonicalIdentity.decodeSnapshotId(request.scope.snapshotId);
    const target = await this.#scopedTarget(store, access, snapshotId, scopedAccess);
    if (target.kind !== 'ready') return target;
    const { value } = target;
    const origins = value.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(scopedAccess, origins.length, 2);
    const result = await store.read(value, control, async (reader) => {
      const facts = await VerifiedStructureFacts.collect(reader, request, control);
      if (facts.kind !== 'ready') return facts;
      const projection = SirProjection.forStructure(facts.value, 'admitted', this.#paging(access));
      const scene = this.#contract.scene(projection.scene(request));
      control.charge('bytes', Buffer.byteLength(JSON.stringify(scene)));
      return { kind: 'ready', value: scene };
    });
    if (!(await this.#authorizeOrigins(origins, scopedAccess)))
      return { kind: 'failed', reason: 'unavailable' };
    if (result.kind !== 'ready') return result;
    const remembered = await store.rememberIssued(
      value,
      result.value,
      this.#semanticWork(scopedAccess, origins.length, 1),
    );
    if (!(await this.#authorizeOrigins(origins, scopedAccess)))
      return { kind: 'failed', reason: 'unavailable' };
    return remembered.kind === 'ready' ? result : remembered;
  }

  async #inspectStructure(
    store: ScopedStructureStore,
    access: AccessGrant,
    request: InspectorRequest,
    projection: ProjectionRequest,
    read: SirEvidenceRead,
    scopedAccess: ScopedStructureAccess,
    onProvenance?: (provenance: WorkspaceInspectionProvenance) => void,
  ): Promise<StructureReadResult<InspectorResponse>> {
    const snapshotId = CanonicalIdentity.decodeSnapshotId(request.snapshotId);
    const target = await this.#scopedTarget(store, access, snapshotId, scopedAccess);
    if (target.kind !== 'ready') return target;
    const { value } = target;
    const origins = value.origins.map((origin) => this.#origin(origin));
    const control = this.#semanticWork(
      scopedAccess,
      origins.length,
      request.section === 'source' ? 2 : 1,
    );
    const result = await store.read(value, control, async (reader) => {
      const facts = await VerifiedStructureFacts.collect(reader, projection, control);
      if (facts.kind !== 'ready') return facts;
      const projector = SirProjection.forStructure(facts.value, 'admitted', this.#paging(access));
      const scene = this.#contract.scene(projector.scene(projection));
      const selection = await VerifiedStructureSelection.collect(
        reader,
        facts.value,
        scene,
        request,
        control,
      );
      if (selection.kind !== 'ready') return selection;
      const admissionPolicy =
        request.section === 'overview' && onProvenance !== undefined
          ? ((await reader.sourceBindingPolicy?.()) ?? 'unknown')
          : undefined;
      return { kind: 'ready', value: { selection: selection.value, projector, admissionPolicy } };
    });
    if (result.kind !== 'ready') {
      return (await this.#authorizeOrigins(origins, scopedAccess))
        ? result
        : { kind: 'failed', reason: 'unavailable' };
    }
    const primary = value.origins.find(({ id }) => id === value.snapshot.sourceRevisionId);
    if (primary === undefined) return { kind: 'failed', reason: 'unavailable' };
    const dependencies = value.origins
      .filter(({ id }) => id !== primary.id)
      .map((origin) => this.#origin(origin));
    const { projector, selection, admissionPolicy } = result.value;
    try {
      let interpretation: SelectedInterpretation = { interpretedLabel: false };
      const answer = this.#contract.inspection(
        await this.#inspectEvidence(
          request,
          this.#origin(primary),
          dependencies,
          (evidence) =>
            SirInspector.forStructure(selection, evidence, (set) => projector.members(set)),
          async (location) => {
            if (!(await this.#authorizeOrigins(origins, scopedAccess)))
              throw new StructureReadError('unavailable');
            return await read(location, control);
          },
          (location) => this.#retainedExcerpt(store, value, location, control),
          (selected) => {
            interpretation = selected;
          },
        ),
      );
      control.charge('bytes', Buffer.byteLength(JSON.stringify(answer)));
      if (!(await this.#authorizeOrigins(origins, scopedAccess)))
        return { kind: 'failed', reason: 'unavailable' };
      if (admissionPolicy !== undefined)
        onProvenance?.({ policy: admissionPolicy, ...interpretation });
      return { kind: 'ready', value: answer };
    } catch (error) {
      if (!(await this.#authorizeOrigins(origins, scopedAccess)))
        return { kind: 'failed', reason: 'unavailable' };
      throw error;
    }
  }

  async #inspectEvidence<Version extends ProjectionTransportVersion>(
    request: ProjectionInspectionRequest<Version>,
    primary: SourceOrigin,
    dependencies: readonly SourceOrigin[],
    createInspector: (evidence: PinnedEvidence) => SirInspector,
    read: SirEvidenceRead,
    retain?: (location: EvidenceLocation) => Promise<RetainedSourceExcerpt | undefined>,
    onInterpretation?: (interpretation: SelectedInterpretation) => void,
  ): Promise<ProjectionInspectionResponse<Version>> {
    let acquired:
      { readonly location: EvidenceLocation; readonly bytes: Uint8Array | undefined } | undefined;
    let retained: RetainedSourceExcerpt | undefined;
    let oversized = false;
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(primary, dependencies),
      {
        read: (origin, path) =>
          origin.repository === acquired?.location.repositoryIdentifier &&
          origin.revision === acquired.location.revisionIdentifier &&
          acquired.location.path === path
            ? acquired.bytes
            : undefined,
      },
      () => retained,
    );
    const inspector = createInspector(evidence);
    if (request.section === 'source') {
      const location = inspector.locate(request);
      PinnedEvidence.assertPath(location.path);
      retained = await retain?.(location);
      if (retained === undefined) {
        const content = await read(location);
        oversized = content === 'too-large';
        acquired = { location, bytes: content === 'too-large' ? undefined : content };
      }
    }
    const response = inspector.inspect(request, onInterpretation);
    return oversized && response.section === 'source'
      ? { ...response, data: { location: response.data.location, status: 'too-large' } }
      : response;
  }

  async #retainedExcerpt(
    store: ScopedStructureStore,
    target: ScopedStructureTarget,
    location: EvidenceLocation,
    control: StructureReadControl,
  ): Promise<RetainedSourceExcerpt | undefined> {
    const result = await store.retainedExcerpt?.(target, location, control);
    return result === undefined ? undefined : this.#scopedValue(result);
  }

  async #scopedTarget(
    store: ScopedStructureStore,
    access: AccessGrant,
    snapshotId: SnapshotId,
    scopedAccess: ScopedStructureAccess,
  ): Promise<StructureReadResult<ScopedStructureTarget>> {
    const result = await ScopedReadTrace.measureAsync(
      scopedAccess.control,
      phase.snapshotResolution,
      () => store.resolve(access.workspaceId, snapshotId, scopedAccess.control),
    );
    if (result.kind !== 'ready') {
      switch (result.reason) {
        case 'outside-pilot':
        case 'reader-limit':
        case 'deadline':
        case 'cancelled':
        case 'storage-failure':
          return result;
        case 'unknown-context':
        case 'unsupported-context':
        case 'incompatible-contexts':
        case 'invalid-selection':
        case 'unavailable':
          return { kind: 'failed', reason: 'unavailable' };
      }
    }
    const target = result.value;
    const primary = target.origins.find(({ id }) => id === target.snapshot.sourceRevisionId);
    if (
      target.seal.workspaceId !== access.workspaceId ||
      target.snapshot.snapshotId !== snapshotId ||
      primary?.repositoryIdentifier !== access.repositoryId ||
      !(await this.#authorizeOrigins(
        target.origins.map((origin) => this.#origin(origin)),
        scopedAccess,
      ))
    )
      return { kind: 'failed', reason: 'unavailable' };
    return result;
  }

  async #authorizeOrigins(
    origins: readonly SourceOrigin[],
    scoped: ScopedStructureAccess,
  ): Promise<boolean> {
    let validUntil = Number.POSITIVE_INFINITY;
    for (const origin of origins) {
      scoped.control.charge('items', 0);
      const expiry = await scoped.authorize(origin);
      scoped.control.charge('items', 0);
      if (expiry === undefined) return false;
      validUntil = Math.min(validUntil, expiry);
    }
    return scoped.now() < validUntil;
  }

  #semanticWork(
    scoped: ScopedStructureAccess,
    origins: number,
    checks: number,
  ): StructureReadControl {
    const lookups = origins * checks * authorizationLookupsPerOrigin;
    return ScopedReadTrace.reserve(scoped.control, {
      statements: lookups,
      rows: lookups,
      items: lookups,
    });
  }

  #origin(record: Record_SourceRevision): SourceOrigin {
    return { repository: record.repositoryIdentifier, revision: record.revisionIdentifier };
  }

  #viewHandles(access: AccessGrant, secret: string): SirViewHandles {
    const generation = 'publicationGeneration' in access ? access.publicationGeneration : undefined;
    return new SirViewHandles(secret, typeof generation === 'number' ? generation : undefined);
  }

  #scopedValue<Value>(result: StructureReadResult<Value>): Value | undefined {
    if (result.kind === 'ready') return result.value;
    if (result.reason === 'unavailable') return undefined;
    if (result.reason === 'invalid-selection')
      throw new ProjectionScopeError('The selected scope is unavailable');
    throw new StructureReadError(result.reason);
  }

  async #loadInventory(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    request: ProjectionRequest,
  ): Promise<ProjectionInventory | undefined> {
    if (request.scope.anchor.kind !== 'workspace-index') return undefined;
    const source = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (source?.kind !== RecordKinds.SourceRevision) return undefined;
    return this.#inventory?.(access, source.revisionIdentifier);
  }

  #projector(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    inventory?: ProjectionInventory,
  ): SirProjection {
    return new SirProjection(snapshot, 'admitted', this.#paging(access), inventory);
  }

  #paging(access: AccessGrant): { workspaceId: string; cursorSecret: string } | undefined {
    return this.#cursorSecret === undefined
      ? undefined
      : { workspaceId: access.workspaceId, cursorSecret: this.#cursorSecret };
  }

  async #snapshot(access: AccessGrant, id: string): Promise<ReadableSirSnapshot | undefined> {
    const snapshot = await this.#reader.find(
      access.workspaceId,
      CanonicalIdentity.decodeSnapshotId(id),
    );
    return snapshot !== undefined && this.#canReadPrimary(snapshot, access) ? snapshot : undefined;
  }

  #canReadPrimary(snapshot: ReadableSirSnapshot, access: AccessGrant): boolean {
    const primary = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    return (
      primary?.kind === RecordKinds.SourceRevision &&
      primary.repositoryIdentifier === access.repositoryId
    );
  }

  #dependencies(snapshot: ReadableSirSnapshot): readonly SourceOrigin[] {
    return snapshot.records.flatMap((record) =>
      record.kind === RecordKinds.SourceRevision && record.id !== snapshot.sourceRevisionId
        ? [{ repository: record.repositoryIdentifier, revision: record.revisionIdentifier }]
        : [],
    );
  }

  async #authorizedDependencies(
    snapshot: ReadableSirSnapshot,
    authorize?: DependencyReadGrant,
  ): Promise<boolean> {
    for (const origin of this.#dependencies(snapshot)) {
      if (authorize === undefined || !(await authorize(origin))) return false;
    }
    return true;
  }
}
