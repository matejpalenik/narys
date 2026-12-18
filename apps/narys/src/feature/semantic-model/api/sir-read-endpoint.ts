import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PinnedFilesRequestSchema } from '../../architecture';
import type {
  ScopedWorkspaceBackend,
  WorkspaceReadServices,
  WorkspaceReadServicesSource,
} from '../application/projection/sir-read-services';
import { ProjectionScopeError } from '@narys/projection/engine';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import type {
  DependencyReadGrant,
  ScopedStructureAccess,
  SirEvidenceRead,
  WorkspaceInspectionProvenance,
} from '../application/projection/sir-workspace-reads';
import {
  ScopedReadTrace,
  scopedReadPhase as phase,
} from '../application/projection/scoped-read-trace';
import {
  StructureReadBudget,
  StructureReadError,
  type StructureReadControl,
} from '@narys/projection/structural-projection-read';
import {
  BodyByteLimitError,
  BoundedBody,
} from '@narys/shared/architecture/infrastructure/adapters/http/bounded-body';
import { EvidenceVerificationError } from '@narys/semantic-model/domain/source-evidence';
import {
  interpretedDescriptionHeader,
  interpretedLabelHeader,
  sourceBindingPolicyHeader,
} from '@narys/projection/workspace-inspection-provenance';
import { ProjectionWireError } from '@narys/projection/wire';
import {
  type AccessGrant,
  type GuestWorkspaceGrant,
  WorkspacePublication,
} from '@narys/shared/architecture';

import {
  sirComparisonSide,
  type SirComparisonSide,
} from '../application/projection/sir-view-handles';

const pin = z
  .string()
  .regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/)
  .transform((value) => CanonicalIdentity.decodeSnapshotId(value));
const page = { snapshotId: pin, cursor: z.string().min(1).max(4096).optional() };
const overviewAddress = z.union([
  z.strictObject({ scope: z.literal('overview') }),
  z.strictObject({ ...page, scope: z.enum(['overview', 'modules']) }),
  z.strictObject({
    ...page,
    scope: z.enum([
      'structure',
      'references',
      'dependencies',
      'capabilities',
      'implementations',
      'participants',
    ]),
    anchorId: z
      .string()
      .regex(/^urn:narys:sir:record:[a-f0-9]{64}$/)
      .transform((value) => CanonicalIdentity.decodeRecordId(value)),
  }),
]);

const maxScopedRequestBytes = 4 * 1024 * 1024;
const pilotLimits = {
  statements: 400,
  rows: 24_000,
  bytes: 24 * 1024 * 1024,
  items: 48_000,
  timeoutMs: 10_000,
};

type AuthorizedRead = {
  readonly services: WorkspaceReadServices;
  readonly authorizationMs: number;
} & (
  | { readonly guest: false; readonly grant: AccessGrant }
  | { readonly guest: true; readonly grant: GuestWorkspaceGrant }
);

interface ScopedHttpRead extends ScopedStructureAccess {
  readonly backend: () => Promise<ScopedWorkspaceBackend>;
  readonly control: StructureReadBudget;
  readonly trace: ScopedReadTrace;
}

/** Serves the pinned projection and inspector contracts through current workspace authorization. */
export class SirReadEndpoint {
  static #scopedWire: ScopedProjectionWire | undefined;
  readonly #sources: WorkspaceReadServicesSource;

  public constructor(sources: WorkspaceReadServicesSource) {
    this.#sources = sources;
  }

  /** Serves the signed-in workspace overview without a full-snapshot fallback. */
  public async overview(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId, false);
    if (!authorized || authorized.guest || !authorized.services.targetSaved)
      return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const address = overviewAddress.safeParse(Object.fromEntries(params));
    if (!address.success || params.size !== new Set(params.keys()).size)
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    const scoped = SirReadEndpoint.#scoped(request, authorized);
    if (!scoped) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    const query = address.data;
    const scope =
      'anchorId' in query ? { kind: query.scope, anchorId: query.anchorId } : { kind: query.scope };
    try {
      const view = await services.canonicalReads.overview(
        grant,
        {
          scope,
          ...('snapshotId' in query && { snapshotId: query.snapshotId }),
          ...('cursor' in query && query.cursor ? { cursor: query.cursor } : {}),
        },
        scoped,
      );
      const state =
        !view && !('snapshotId' in query)
          ? await services.canonicalReads.initialStatus(grant)
          : undefined;
      const current = await this.#currentSignedIn(request, authorized);
      return SirReadEndpoint.#observe(scoped, 'overview', () => {
        if (current) {
          if (view) return SirReadEndpoint.#json(view);
          if (state === 'queued') return SirReadEndpoint.#json({ status: 'pending' }, 202);
          if (state === 'failed')
            return SirReadEndpoint.#json({ error: 'analysis-unavailable' }, 409);
        }
        return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
      });
    } catch (error) {
      return SirReadEndpoint.#observe(
        scoped,
        'overview',
        () => SirReadEndpoint.#failure(error),
        error,
      );
    }
  }

  /** Materializes a projection from an immutable, authorized SIR snapshot. */
  public async project(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId);
    if (authorized === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    const comparison = SirReadEndpoint.#comparisonSelection(new URL(request.url).searchParams);
    if (comparison === null) return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    try {
      scoped = SirReadEndpoint.#scoped(request, authorized);
      const input = await SirReadEndpoint.#input(request, scoped?.control);
      if (authorized.guest && !SirReadEndpoint.#usesScopedProjection(input))
        return SirReadEndpoint.#observe(scoped, 'projection', () =>
          SirReadEndpoint.#json({ error: 'unavailable' }, 404),
        );
      if (SirReadEndpoint.#usesScopedProjection(input)) {
        if (scoped === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
        const wire = (SirReadEndpoint.#scopedWire ??= new ScopedProjectionWire());
        const projection = ScopedReadTrace.measure(scoped.control, phase.validation, () =>
          wire.request(input),
        );
        scoped.trace.describe(projection.scope);
        const result =
          comparison === undefined
            ? await services.canonicalReads.projectScoped(grant, projection, wire, scoped)
            : await services.canonicalReads.projectComparisonSide(
                grant,
                comparison,
                projection,
                wire,
                scoped,
              );
        if (result !== undefined) scoped.trace.projected(result);
        return SirReadEndpoint.#observe(scoped, 'projection', () =>
          result === undefined
            ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
            : SirReadEndpoint.#json(result),
        );
      }
      if (comparison !== undefined)
        return SirReadEndpoint.#observe(scoped, 'projection', () =>
          SirReadEndpoint.#json({ error: 'invalid-query' }, 400),
        );
      const projection = services.canonicalWire.projectionRequest(input);
      const scene = await services.canonicalReads.project(
        grant,
        projection,
        SirReadEndpoint.#dependencyRead(request, authorized),
        scoped,
      );
      if (
        scene !== undefined &&
        scoped === undefined &&
        !(await this.#currentSignedIn(request, authorized))
      )
        return SirReadEndpoint.#observe(scoped, 'projection', () =>
          SirReadEndpoint.#json({ error: 'unavailable' }, 404),
        );
      return SirReadEndpoint.#observe(scoped, 'projection', () =>
        scene === undefined
          ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
          : SirReadEndpoint.#json(scene),
      );
    } catch (error) {
      return SirReadEndpoint.#observe(
        scoped,
        'projection',
        () => SirReadEndpoint.#failure(error),
        error,
      );
    }
  }

  /** Gives the projection frontend an authorized scene on the active canonical model. */
  public async initial(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId);
    if (authorized === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const snapshotId = params.get('snapshotId');
    const version =
      params.get('projectionVersion') ?? (authorized.guest ? scopedProjectionVersion : null);
    const comparison = SirReadEndpoint.#comparisonSelection(params);
    if (version !== null && version !== scopedProjectionVersion)
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    if (snapshotId !== null && !/^urn:narys:sir:snapshot:[a-f0-9]{64}$/.test(snapshotId))
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    if (comparison === null || (comparison !== undefined && snapshotId !== null))
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    try {
      const { services, grant } = authorized;
      scoped =
        version === scopedProjectionVersion
          ? SirReadEndpoint.#scoped(request, authorized)
          : undefined;
      if (comparison !== undefined) {
        const scene =
          scoped === undefined
            ? undefined
            : await services.canonicalReads.architectureComparisonSide(
                grant,
                comparison.pairId,
                comparison.side,
                (SirReadEndpoint.#scopedWire ??= new ScopedProjectionWire()),
                scoped,
              );
        if (scene !== undefined) scoped?.trace.projected(scene);
        return SirReadEndpoint.#observe(scoped, 'initial', () =>
          scene === undefined
            ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
            : SirReadEndpoint.#json(scene),
        );
      }
      const scene = await services.canonicalReads.initial(
        grant,
        snapshotId ?? undefined,
        SirReadEndpoint.#dependencyRead(request, authorized),
        scoped === undefined
          ? undefined
          : {
              wire: (SirReadEndpoint.#scopedWire ??= new ScopedProjectionWire()),
              access: scoped,
            },
      );
      if (scene !== undefined) {
        if (scene.schemaVersion === scopedProjectionVersion) {
          scoped?.trace.projected(scene);
          return SirReadEndpoint.#observe(scoped, 'initial', () => SirReadEndpoint.#json(scene));
        }
        const current = await this.#currentSignedIn(request, authorized);
        return SirReadEndpoint.#observe(scoped, 'initial', () =>
          current
            ? SirReadEndpoint.#json(scene)
            : SirReadEndpoint.#json({ error: 'unavailable' }, 404),
        );
      }
      if (!authorized.guest && snapshotId === null && services.targetSaved) {
        const status = await services.canonicalReads.initialStatus(grant);
        if (status !== undefined && (await this.#currentSignedIn(request, authorized)))
          return SirReadEndpoint.#observe(scoped, 'initial', () =>
            status === 'queued'
              ? SirReadEndpoint.#json({ status: 'pending' }, 202)
              : SirReadEndpoint.#json({ error: 'analysis-unavailable' }, 409),
          );
      }
      return SirReadEndpoint.#observe(scoped, 'initial', () =>
        SirReadEndpoint.#json({ error: 'unavailable' }, 404),
      );
    } catch (error) {
      return SirReadEndpoint.#observe(
        scoped,
        'initial',
        () => SirReadEndpoint.#failure(error),
        error,
      );
    }
  }

  /** Returns canonical branch interval comparisons under the current workspace grant. */
  public async comparisons(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId);
    if (authorized === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const format = params.get('format') ?? (authorized.guest ? 'architecture' : null);
    const pairId = params.get('pairId');
    const purpose = params.get('purpose');
    if (
      (format !== null && format !== 'architecture') ||
      (pairId !== null && (format !== 'architecture' || !/^pair:[a-f0-9]{64}$/.test(pairId))) ||
      (purpose !== null &&
        (purpose !== 'same-revision-correction' ||
          format !== 'architecture' ||
          pairId !== null ||
          params.getAll('purpose').length !== 1))
    )
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    if (format === 'architecture') {
      const scoped = SirReadEndpoint.#scoped(request, authorized);
      if (scoped === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
      try {
        const result = await authorized.services.canonicalReads.architectureComparison(
          authorized.grant,
          pairId ?? undefined,
          scoped,
          purpose === null ? 'latest' : 'correction',
        );
        return SirReadEndpoint.#observe(scoped, 'comparison', () =>
          result === undefined
            ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
            : SirReadEndpoint.#json(result),
        );
      } catch (error) {
        return SirReadEndpoint.#observe(
          scoped,
          'comparison',
          () => SirReadEndpoint.#failure(error),
          error,
        );
      }
    }
    const comparisons = await authorized.services.canonicalReads.comparisons(authorized.grant);
    return comparisons === undefined || !(await this.#currentSignedIn(request, authorized))
      ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
      : SirReadEndpoint.#json(comparisons);
  }

  /** Browses the complete tracked tree for an already authorized workspace revision. */
  public async files(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId);
    if (authorized === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const input = PinnedFilesRequestSchema.safeParse(Object.fromEntries(params));
    if (!input.success || params.size !== new Set(params.keys()).size)
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    if (authorized.guest) {
      const { snapshotId } = input.data;
      const scoped = SirReadEndpoint.#scoped(request, authorized);
      if (
        scoped === undefined ||
        snapshotId === undefined ||
        !(await authorized.services.canonicalReads.authorizeExactSnapshot(
          authorized.grant,
          snapshotId,
          scoped,
        ))
      )
        return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
      const page = await authorized.services.files(authorized.grant, input.data);
      return page !== undefined &&
        (await authorized.services.canonicalReads.authorizeExactSnapshot(
          authorized.grant,
          snapshotId,
          scoped,
        ))
        ? SirReadEndpoint.#json(page)
        : SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    }
    const page = await authorized.services.files(authorized.grant, input.data);
    if (page === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    return (await this.#currentSignedIn(request, authorized))
      ? SirReadEndpoint.#json(page)
      : SirReadEndpoint.#json({ error: 'unavailable' }, 404);
  }

  /** Inspects a server-issued scene and reads exact source only for an authorized citation. */
  public async inspect(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.#authorized(request, workspaceId);
    if (authorized === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    const comparison = SirReadEndpoint.#comparisonSelection(new URL(request.url).searchParams);
    if (comparison === null) return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    let provenance: WorkspaceInspectionProvenance | undefined;
    const recordProvenance = (metadata: WorkspaceInspectionProvenance) => {
      provenance = metadata;
    };
    try {
      scoped = SirReadEndpoint.#scoped(request, authorized);
      const input = await SirReadEndpoint.#input(request, scoped?.control);
      if (authorized.guest && !SirReadEndpoint.#usesScopedProjection(input))
        return SirReadEndpoint.#observe(scoped, 'inspector', () =>
          SirReadEndpoint.#json({ error: 'unavailable' }, 404),
        );
      const read: SirEvidenceRead = async (location, control) => {
        const work = control ?? scoped?.control;
        const input = {
          repositoryId: location.repositoryIdentifier,
          revision: location.revisionIdentifier,
          path: location.path,
          signal: work?.signal ?? request.signal,
        };
        if (work === undefined || scoped === undefined)
          return await services.repository.readEvidenceAt(input);
        work.charge('items', 0);
        try {
          const backend = await scoped.backend();
          work.charge('items', 0);
          const bytes = await backend.readEvidenceAt(input, work.remaining('bytes'));
          work.charge('bytes', bytes?.byteLength ?? 0);
          return bytes;
        } catch (error) {
          if (error instanceof StructureReadError) throw error;
          work.charge('items', 0);
          return error instanceof BodyByteLimitError ? 'too-large' : undefined;
        }
      };
      if (SirReadEndpoint.#usesScopedProjection(input)) {
        if (scoped === undefined) return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
        const wire = (SirReadEndpoint.#scopedWire ??= new ScopedProjectionWire());
        const selection = ScopedReadTrace.measure(scoped.control, phase.validation, () =>
          wire.inspectorRequest(input),
        );
        const result = await services.canonicalReads.inspectScoped(
          grant,
          selection,
          wire,
          read,
          scoped,
          comparison,
          recordProvenance,
        );
        if (result?.section === 'source') scoped.trace.inspected(result.data.status);
        return SirReadEndpoint.#observe(scoped, 'inspector', () =>
          result === undefined
            ? SirReadEndpoint.#json({ error: 'unavailable' }, 404)
            : SirReadEndpoint.#json(result, 200, provenance),
        );
      }
      if (comparison !== undefined)
        return SirReadEndpoint.#observe(scoped, 'inspector', () =>
          SirReadEndpoint.#json({ error: 'invalid-query' }, 400),
        );
      const result = await services.canonicalReads.inspect(
        grant,
        services.canonicalWire.inspectorRequest(input),
        read,
        SirReadEndpoint.#dependencyRead(request, authorized),
        scoped,
        recordProvenance,
      );
      if (result === undefined)
        return SirReadEndpoint.#observe(scoped, 'inspector', () =>
          SirReadEndpoint.#json({ error: 'unavailable' }, 404),
        );
      if (result.section === 'source') scoped?.trace.inspected(result.data.status);
      const stillAuthorized =
        scoped !== undefined || (await this.#currentSignedIn(request, authorized));
      return SirReadEndpoint.#observe(scoped, 'inspector', () =>
        stillAuthorized
          ? SirReadEndpoint.#json(result, 200, provenance)
          : SirReadEndpoint.#json({ error: 'unavailable' }, 404),
      );
    } catch (error) {
      return SirReadEndpoint.#observe(
        scoped,
        'inspector',
        () => SirReadEndpoint.#failure(error),
        error,
      );
    }
  }

  static #usesScopedProjection(input: unknown): boolean {
    return (
      typeof input === 'object' &&
      input !== null &&
      'schemaVersion' in input &&
      input.schemaVersion === scopedProjectionVersion
    );
  }

  static #comparisonSelection(params: URLSearchParams): SirComparisonSide | undefined | null {
    const pairIds = params.getAll('pairId');
    const sides = params.getAll('side');
    if (pairIds.length === 0 && sides.length === 0) return undefined;
    if (pairIds.length !== 1 || sides.length !== 1) return null;
    const comparison = sirComparisonSide.safeParse({ pairId: pairIds[0], side: sides[0] });
    return comparison.success ? comparison.data : null;
  }

  static #scoped(request: Request, authorized: AuthorizedRead): ScopedHttpRead | undefined {
    if (!authorized.services.canonicalReads.scopedStructureEnabled) return undefined;
    const control = new StructureReadBudget(pilotLimits, request.signal);
    const trace = new ScopedReadTrace(control, authorized.authorizationMs);
    let prepared: Promise<ScopedWorkspaceBackend> | undefined;
    const backend = () =>
      (prepared ??= authorized.services.prepareScopedWorkspace(authorized.grant, control));
    return {
      control,
      trace,
      backend,
      now: Date.now,
      authorize: async ({ repository }) => {
        try {
          return await ScopedReadTrace.measureAsync(
            control,
            phase.authorization,
            async () => await (await backend()).authorize(repository, control),
          );
        } catch {
          return undefined;
        }
      },
    };
  }

  static #observe(
    scoped: ScopedHttpRead | undefined,
    route: 'initial' | 'projection' | 'inspector' | 'comparison' | 'overview',
    respond: () => NextResponse,
    failure?: unknown,
  ): NextResponse {
    if (scoped === undefined) return respond();
    let status = 500;
    try {
      const response = ScopedReadTrace.measure(scoped.control, phase.serialization, respond);
      status = response.status;
      return response;
    } finally {
      const diagnostics = scoped.trace.finish(status);
      if (diagnostics !== undefined) {
        const reason =
          status === 500
            ? 'internal-error'
            : failure instanceof StructureReadError
              ? failure.reason
              : undefined;
        process.stderr.write(
          JSON.stringify({
            event: 'scoped-structure-read',
            route,
            status,
            ...(reason === undefined ? {} : { failure: reason }),
            ...scoped.control.metrics(),
            ...diagnostics,
          }) + '\n',
        );
      }
    }
  }

  static async #input(request: Request, control?: StructureReadControl): Promise<unknown> {
    if (control === undefined) return await request.json();
    if (Number(request.headers.get('content-length')) > maxScopedRequestBytes)
      throw new BodyByteLimitError();
    let bytes: Uint8Array;
    try {
      bytes = await BoundedBody.read(request.body, maxScopedRequestBytes, control.signal);
    } catch (error: unknown) {
      // A disconnected transport can reject its pending read before it reports cancellation.
      control.charge('bytes', 0);
      throw error;
    }
    control.charge('bytes', bytes.byteLength);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  static #dependencyRead(request: Request, authorized: AuthorizedRead): DependencyReadGrant {
    return async (origin) => {
      if (authorized.guest && 'publicationGeneration' in authorized.grant) {
        return (
          (
            await authorized.services.publication.authorize(
              authorized.grant.workspaceId,
              authorized.grant.repositoryId,
              request.signal,
              authorized.grant.publicationGeneration,
              origin.repository,
            )
          ).kind === 'public'
        );
      }
      const checked = await authorized.services.access.authorize({
        workspaceId: authorized.grant.workspaceId,
        sessionId: authorized.grant.sessionId,
        repositoryId: origin.repository,
        permission: 'read',
        signal: request.signal,
      });
      return checked.kind === 'allow' && checked.grant.repositoryId === origin.repository;
    };
  }

  async #currentSignedIn(request: Request, previous: AuthorizedRead): Promise<boolean> {
    if (previous.guest) return false;
    const current = await this.#authorized(request, previous.grant.workspaceId, false);
    return (
      current?.guest === false &&
      current.grant.repositoryId === previous.grant.repositoryId &&
      current.grant.sessionId === previous.grant.sessionId &&
      current.grant.userId === previous.grant.userId
    );
  }

  async #authorized(
    request: Request,
    workspaceId: string,
    allowGuest: boolean = true,
  ): Promise<AuthorizedRead | undefined> {
    const started = performance.now();
    const services = await this.#sources.forRequest(request.headers);
    if (services.workspaceId !== workspaceId || services.repositoryId === undefined)
      return undefined;
    if (services.session === undefined) {
      if (!allowGuest || !services.targetSaved || !services.canonicalReads.scopedStructureEnabled)
        return undefined;
      const decision = await services.publication.authorize(
        workspaceId,
        services.repositoryId,
        request.signal,
      );
      return decision.kind === 'public'
        ? {
            services,
            guest: true as const,
            grant: WorkspacePublication.grant(workspaceId, services.repositoryId, decision),
            authorizationMs: performance.now() - started,
          }
        : undefined;
    }
    const access = await services.access.authorize({
      workspaceId,
      repositoryId: services.repositoryId,
      sessionId: services.session?.sessionId ?? null,
      permission: 'read',
      signal: request.signal,
    });
    return access.kind === 'allow'
      ? {
          services,
          grant: access.grant,
          guest: false as const,
          authorizationMs: performance.now() - started,
        }
      : undefined;
  }

  static #failure(error: unknown): NextResponse {
    if (error instanceof BodyByteLimitError)
      return SirReadEndpoint.#json({ error: 'request-too-large' }, 413);
    if (error instanceof StructureReadError) {
      switch (error.reason) {
        case 'unknown-context':
        case 'unsupported-context':
        case 'incompatible-contexts':
          return SirReadEndpoint.#json({ error: error.reason }, 422);
        case 'reader-limit':
          return SirReadEndpoint.#json({ error: 'reader-limit' }, 422);
        case 'cancelled':
          return SirReadEndpoint.#json({ error: 'reader-cancelled' }, 503);
        case 'deadline':
          return SirReadEndpoint.#json({ error: 'reader-deadline' }, 503);
        case 'storage-failure':
          return SirReadEndpoint.#json({ error: 'reader-unavailable' }, 503);
        case 'invalid-selection':
          return SirReadEndpoint.#json({ error: 'unsupported-selection' }, 422);
        case 'outside-pilot':
        case 'unavailable':
          return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
      }
    }
    if (
      error instanceof DOMException &&
      (error.name === 'AbortError' || error.name === 'TimeoutError')
    )
      return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    if (
      error instanceof SyntaxError ||
      (error instanceof ProjectionWireError && error.boundary === 'request')
    ) {
      return SirReadEndpoint.#json({ error: 'invalid-query' }, 400);
    }
    if (error instanceof EvidenceVerificationError)
      return SirReadEndpoint.#json({ error: 'unavailable' }, 404);
    if (error instanceof ProjectionScopeError)
      return SirReadEndpoint.#json({ error: 'unsupported-selection' }, 422);
    throw error;
  }

  static #json(
    body: unknown,
    status = 200,
    provenance?: WorkspaceInspectionProvenance,
  ): NextResponse {
    return NextResponse.json(body, {
      status,
      headers: {
        'Cache-Control': 'private, no-store',
        ...(provenance === undefined ? {} : { [sourceBindingPolicyHeader]: provenance.policy }),
        ...(provenance?.interpretedLabel === true ? { [interpretedLabelHeader]: 'ai' } : {}),
        ...(provenance?.descriptionAssertionId === undefined
          ? {}
          : { [interpretedDescriptionHeader]: provenance.descriptionAssertionId }),
      },
    });
  }
}
