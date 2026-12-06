import type { ProjectionRequest, ProjectionScene } from '@narys/projection/model';
import pins from '@narys/projection/policy-pins.json';
import registry from '@narys/projection/mapping-registry.json';
import type {
  EvidenceLocation,
  InspectorRequest,
  InspectorResponse,
} from '@narys/projection/inspector-model';
import type { SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirInspector } from '@narys/projection/inspector';
import { type ProjectionInventory, SirProjection } from '@narys/projection/engine';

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

/** Decodes canonical projection contracts at the boundary without reinterpreting their meaning. */
export interface SirSceneContract {
  projectionRequest(input: unknown): ProjectionRequest;
  scene(input: unknown): ProjectionScene;
  inspection(input: InspectorResponse): InspectorResponse;
}

/** Performs a current independent dependency access check before disclosing a snapshot. */
export type DependencyReadGrant = (origin: SourceOrigin) => Promise<boolean>;

/** Resolves projection and inspector reads using a current workspace authorization grant. */
export class SirWorkspaceReads {
  constructor(
    private readonly contract: SirSceneContract,
    private readonly reader: SirSceneReader,
    private readonly cursorSecret?: string,
    private readonly inventory?: (
      access: AccessGrant,
      revision: string,
    ) => Promise<ProjectionInventory | undefined>,
  ) {}

  /** Returns a schema-checked scene and records its input for later inspection. */
  async project(
    access: AccessGrant,
    request: ProjectionRequest,
    dependencyRead?: DependencyReadGrant,
  ): Promise<ProjectionScene | undefined> {
    const snapshot = await this.snapshot(access, request.scope.snapshotId);
    if (snapshot === undefined) return undefined;
    if (!(await this.authorizedDependencies(snapshot, dependencyRead))) return undefined;
    return this.materialize(
      access,
      snapshot,
      request,
      await this.loadInventory(access, snapshot, request),
    );
  }

  /** Opens a witnessed capability or an inventory-backed entry into a repository without one. */
  async initial(
    access: AccessGrant,
    snapshotId?: string,
    dependencyRead?: DependencyReadGrant,
  ): Promise<ProjectionScene | undefined> {
    const snapshot =
      snapshotId === undefined
        ? await this.reader.active?.(access.workspaceId)
        : await this.snapshot(access, snapshotId);
    if (
      snapshot === undefined ||
      !this.canReadPrimary(snapshot, access) ||
      !(await this.authorizedDependencies(snapshot, dependencyRead))
    )
      return undefined;
    const systems = snapshot.records.filter(
      ({ kind, semanticDescription }) => kind === 'System' && Boolean(semanticDescription?.trim()),
    );
    const architecture =
      systems.length === 1 &&
      snapshot.records.some(
        ({ kind, semanticDescription }) =>
          (kind === 'Component' || kind === 'Application') && Boolean(semanticDescription?.trim()),
      )
        ? systems[0]
        : undefined;
    const exposed: ReadonlySet<string> = new Set(
      snapshot.associations.flatMap((relation) =>
        relation.kind === 'ExposesOperation' ? [relation.sourceId] : [],
      ),
    );
    const boundaries = snapshot.records.filter(
      ({ id, kind }) =>
        exposed.has(id) &&
        registry.recordKinds[kind].perspectives.some((p) => p === 'architecture'),
    );
    const applications = boundaries.filter((record) => record.kind === 'Application');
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
            (record) => record.kind === 'Sequence' && record.placement?.kind === 'root',
          )
        : [];
    const source = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    const inventory =
      overview === undefined &&
      (body === undefined || anotherBody !== undefined) &&
      source?.kind === 'SourceRevision'
        ? await this.inventory?.(access, source.revisionIdentifier)
        : undefined;
    const root = overview ?? body;
    const entry =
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
    const request = this.contract.projectionRequest({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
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
    return this.materialize(access, snapshot, request, inventory);
  }

  /** Reports pending or failed initial work without disclosing worker diagnostics. */
  async initialStatus(access: AccessGrant): Promise<'queued' | 'failed' | undefined> {
    return this.reader.initialStatus?.(access.workspaceId, access.repositoryId);
  }

  /** Reads comparison results only for an authorized workspace with an active canonical model. */
  async comparisons(access: AccessGrant): Promise<unknown> {
    const active = await this.reader.active?.(access.workspaceId);
    return active !== undefined &&
      this.canReadPrimary(active, access) &&
      this.dependencies(active).length === 0
      ? this.reader.comparisons?.(access.workspaceId)
      : undefined;
  }

  private async materialize(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    request: ProjectionRequest,
    inventory?: ProjectionInventory,
  ): Promise<ProjectionScene> {
    const scene = this.contract.scene(this.projector(access, snapshot, inventory).scene(request));
    await this.reader.rememberScene(
      access.workspaceId,
      snapshot.snapshotId,
      scene.sceneId,
      request,
    );
    return scene;
  }

  /** Reconstructs a server-issued scene before evaluating the selected inspector section. */
  async inspect(
    access: AccessGrant,
    request: InspectorRequest,
    read: (location: EvidenceLocation) => Promise<Uint8Array | undefined>,
    dependencyRead?: DependencyReadGrant,
  ): Promise<InspectorResponse | undefined> {
    const snapshot = await this.snapshot(access, request.snapshotId);
    if (snapshot === undefined) return undefined;
    if (!(await this.authorizedDependencies(snapshot, dependencyRead))) return undefined;
    const associated = await this.reader.sceneRequest(
      access.workspaceId,
      snapshot.snapshotId,
      request.sceneId,
    );
    if (associated === undefined) return undefined;
    const projection = this.contract.projectionRequest(associated);
    const projector = this.projector(
      access,
      snapshot,
      await this.loadInventory(access, snapshot, projection),
    );
    const scene = this.contract.scene(projector.scene(projection));
    const revision = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
    if (revision?.kind !== 'SourceRevision') return undefined;
    const primary = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    let acquired:
      { readonly location: EvidenceLocation; readonly bytes: Uint8Array | undefined } | undefined;
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(primary, this.dependencies(snapshot)),
      {
        read: (origin, path) =>
          origin.repository === acquired?.location.repositoryIdentifier &&
          origin.revision === acquired.location.revisionIdentifier &&
          acquired.location.path === path
            ? acquired.bytes
            : undefined,
      },
    );
    const inspector = new SirInspector(snapshot, scene, evidence, (set) => projector.members(set));
    if (request.section === 'source') {
      const location = inspector.locate(request);
      PinnedEvidence.assertPath(location.path);
      acquired = { location, bytes: await read(location) };
      if (!(await this.authorizedDependencies(snapshot, dependencyRead))) return undefined;
    }
    return this.contract.inspection(inspector.inspect(request));
  }

  private async loadInventory(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    request: ProjectionRequest,
  ) {
    if (request.scope.anchor.kind !== 'workspace-index') return undefined;
    const source = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (source?.kind !== 'SourceRevision') return undefined;
    return this.inventory?.(access, source.revisionIdentifier);
  }

  private projector(
    access: AccessGrant,
    snapshot: ReadableSirSnapshot,
    inventory?: ProjectionInventory,
  ): SirProjection {
    return new SirProjection(
      snapshot,
      'admitted',
      this.cursorSecret === undefined
        ? undefined
        : {
            workspaceId: access.workspaceId,
            cursorSecret: this.cursorSecret,
          },
      inventory,
    );
  }

  private async snapshot(
    access: AccessGrant,
    id: string,
  ): Promise<ReadableSirSnapshot | undefined> {
    const snapshot = await this.reader.find(
      access.workspaceId,
      CanonicalIdentity.decodeSnapshotId(id),
    );
    return snapshot !== undefined && this.canReadPrimary(snapshot, access) ? snapshot : undefined;
  }

  private canReadPrimary(snapshot: ReadableSirSnapshot, access: AccessGrant): boolean {
    const primary = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    return (
      primary?.kind === 'SourceRevision' && primary.repositoryIdentifier === access.repositoryId
    );
  }

  private dependencies(snapshot: ReadableSirSnapshot): readonly SourceOrigin[] {
    return snapshot.records.flatMap((record) =>
      record.kind === 'SourceRevision' && record.id !== snapshot.sourceRevisionId
        ? [{ repository: record.repositoryIdentifier, revision: record.revisionIdentifier }]
        : [],
    );
  }

  private async authorizedDependencies(
    snapshot: ReadableSirSnapshot,
    authorize?: DependencyReadGrant,
  ): Promise<boolean> {
    for (const origin of this.dependencies(snapshot)) {
      if (authorize === undefined || !(await authorize(origin))) return false;
    }
    return true;
  }
}
