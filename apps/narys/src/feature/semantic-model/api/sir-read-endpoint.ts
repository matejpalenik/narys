import { NextResponse } from 'next/server';
import {
  createWorkspaceRequestServices,
  type ScopedWorkspaceBackend,
} from '../../architecture/infrastructure/runtime/workspace-runtime';
import { PinnedFilesRequestSchema } from '../../architecture/repository-files-contract';
import { ProjectionScopeError } from '@narys/projection/engine';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import type {
  DependencyReadGrant,
  ScopedStructureAccess,
  SirEvidenceRead,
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
import { ProjectionWireError } from '@narys/projection/wire';
import { WorkspacePublication } from '@narys/shared/architecture/application/workspace-publication';
import {
  sirComparisonSide,
  type SirComparisonSide,
} from '../application/projection/sir-view-handles';

const maxScopedRequestBytes = 4 * 1024 * 1024;
const pilotLimits = {
  statements: 400,
  rows: 24_000,
  bytes: 24 * 1024 * 1024,
  items: 48_000,
  timeoutMs: 10_000,
};

interface ScopedHttpRead extends ScopedStructureAccess {
  readonly backend: () => Promise<ScopedWorkspaceBackend>;
  readonly control: StructureReadBudget;
  readonly trace: ScopedReadTrace;
}

/** Serves the pinned projection and inspector contracts through current workspace authorization. */
export class SirReadEndpoint {
  private constructor() {}
  private static scopedWire: ScopedProjectionWire | undefined;

  /** Materializes a projection from an immutable, authorized SIR snapshot. */
  static async project(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    const comparison = this.comparisonSelection(new URL(request.url).searchParams);
    if (comparison === null) return this.json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    try {
      scoped = this.scoped(request, authorized);
      const input = await this.input(request, scoped?.control);
      if (authorized.guest && !this.usesScopedProjection(input))
        return this.observe(scoped, 'projection', () => this.json({ error: 'unavailable' }, 404));
      if (this.usesScopedProjection(input)) {
        if (scoped === undefined) return this.json({ error: 'unavailable' }, 404);
        const wire = (this.scopedWire ??= new ScopedProjectionWire());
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
        return this.observe(scoped, 'projection', () =>
          result === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(result),
        );
      }
      if (comparison !== undefined)
        return this.observe(scoped, 'projection', () => this.json({ error: 'invalid-query' }, 400));
      const projection = services.canonicalWire.projectionRequest(input);
      const scene = await services.canonicalReads.project(
        grant,
        projection,
        this.dependencyRead(request, authorized),
        scoped,
      );
      if (
        scene !== undefined &&
        scoped === undefined &&
        !(await this.currentSignedIn(request, authorized))
      )
        return this.observe(scoped, 'projection', () => this.json({ error: 'unavailable' }, 404));
      return this.observe(scoped, 'projection', () =>
        scene === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(scene),
      );
    } catch (error) {
      return this.observe(scoped, 'projection', () => this.failure(error), error);
    }
  }

  /** Gives the projection frontend an authorized scene on the active canonical model. */
  static async initial(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const snapshotId = params.get('snapshotId');
    const version =
      params.get('projectionVersion') ?? (authorized.guest ? scopedProjectionVersion : null);
    const comparison = this.comparisonSelection(params);
    if (version !== null && version !== scopedProjectionVersion)
      return this.json({ error: 'invalid-query' }, 400);
    if (snapshotId !== null && !/^urn:narys:sir:snapshot:[a-f0-9]{64}$/.test(snapshotId))
      return this.json({ error: 'invalid-query' }, 400);
    if (comparison === null || (comparison !== undefined && snapshotId !== null))
      return this.json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    try {
      const { services, grant } = authorized;
      scoped = version === scopedProjectionVersion ? this.scoped(request, authorized) : undefined;
      if (comparison !== undefined) {
        const scene =
          scoped === undefined
            ? undefined
            : await services.canonicalReads.architectureComparisonSide(
                grant,
                comparison.pairId,
                comparison.side,
                (this.scopedWire ??= new ScopedProjectionWire()),
                scoped,
              );
        if (scene !== undefined) scoped?.trace.projected(scene);
        return this.observe(scoped, 'initial', () =>
          scene === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(scene),
        );
      }
      const scene = await services.canonicalReads.initial(
        grant,
        snapshotId ?? undefined,
        this.dependencyRead(request, authorized),
        scoped === undefined
          ? undefined
          : {
              wire: (this.scopedWire ??= new ScopedProjectionWire()),
              access: scoped,
            },
      );
      if (scene !== undefined) {
        if (scene.schemaVersion === scopedProjectionVersion) {
          scoped?.trace.projected(scene);
          return this.observe(scoped, 'initial', () => this.json(scene));
        }
        const current = await this.currentSignedIn(request, authorized);
        return this.observe(scoped, 'initial', () =>
          current ? this.json(scene) : this.json({ error: 'unavailable' }, 404),
        );
      }
      if (!authorized.guest && snapshotId === null && services.targetSaved) {
        const status = await services.canonicalReads.initialStatus(grant);
        if (status !== undefined && (await this.currentSignedIn(request, authorized)))
          return this.observe(scoped, 'initial', () =>
            status === 'queued'
              ? this.json({ status: 'pending' }, 202)
              : this.json({ error: 'analysis-unavailable' }, 409),
          );
      }
      return this.observe(scoped, 'initial', () => this.json({ error: 'unavailable' }, 404));
    } catch (error) {
      return this.observe(scoped, 'initial', () => this.failure(error), error);
    }
  }

  /** Returns canonical branch interval comparisons under the current workspace grant. */
  static async comparisons(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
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
      return this.json({ error: 'invalid-query' }, 400);
    if (format === 'architecture') {
      const scoped = this.scoped(request, authorized);
      if (scoped === undefined) return this.json({ error: 'unavailable' }, 404);
      try {
        const result = await authorized.services.canonicalReads.architectureComparison(
          authorized.grant,
          pairId ?? undefined,
          scoped,
          purpose === null ? 'latest' : 'correction',
        );
        return this.observe(scoped, 'comparison', () =>
          result === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(result),
        );
      } catch (error) {
        return this.observe(scoped, 'comparison', () => this.failure(error), error);
      }
    }
    const comparisons = await authorized.services.canonicalReads.comparisons(authorized.grant);
    return comparisons === undefined || !(await this.currentSignedIn(request, authorized))
      ? this.json({ error: 'unavailable' }, 404)
      : this.json(comparisons);
  }

  /** Browses the complete tracked tree for an already authorized workspace revision. */
  static async files(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const params = new URL(request.url).searchParams;
    const input = PinnedFilesRequestSchema.safeParse(Object.fromEntries(params));
    if (!input.success || params.size !== new Set(params.keys()).size)
      return this.json({ error: 'invalid-query' }, 400);
    if (authorized.guest) {
      const { snapshotId } = input.data;
      const scoped = this.scoped(request, authorized);
      if (
        scoped === undefined ||
        snapshotId === undefined ||
        !(await authorized.services.canonicalReads.authorizeExactSnapshot(
          authorized.grant,
          snapshotId,
          scoped,
        ))
      )
        return this.json({ error: 'unavailable' }, 404);
      const page = await authorized.services.files(authorized.grant, input.data);
      return page !== undefined &&
        (await authorized.services.canonicalReads.authorizeExactSnapshot(
          authorized.grant,
          snapshotId,
          scoped,
        ))
        ? this.json(page)
        : this.json({ error: 'unavailable' }, 404);
    }
    const page = await authorized.services.files(authorized.grant, input.data);
    if (page === undefined) return this.json({ error: 'unavailable' }, 404);
    return (await this.currentSignedIn(request, authorized))
      ? this.json(page)
      : this.json({ error: 'unavailable' }, 404);
  }

  /** Inspects a server-issued scene and reads exact source only for an authorized citation. */
  static async inspect(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    const comparison = this.comparisonSelection(new URL(request.url).searchParams);
    if (comparison === null) return this.json({ error: 'invalid-query' }, 400);
    let scoped: ScopedHttpRead | undefined;
    try {
      scoped = this.scoped(request, authorized);
      const input = await this.input(request, scoped?.control);
      if (authorized.guest && !this.usesScopedProjection(input))
        return this.observe(scoped, 'inspector', () => this.json({ error: 'unavailable' }, 404));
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
      if (this.usesScopedProjection(input)) {
        if (scoped === undefined) return this.json({ error: 'unavailable' }, 404);
        const wire = (this.scopedWire ??= new ScopedProjectionWire());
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
        );
        if (result?.section === 'source') scoped.trace.inspected(result.data.status);
        return this.observe(scoped, 'inspector', () =>
          result === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(result),
        );
      }
      if (comparison !== undefined)
        return this.observe(scoped, 'inspector', () => this.json({ error: 'invalid-query' }, 400));
      const result = await services.canonicalReads.inspect(
        grant,
        services.canonicalWire.inspectorRequest(input),
        read,
        this.dependencyRead(request, authorized),
        scoped,
      );
      if (result === undefined)
        return this.observe(scoped, 'inspector', () => this.json({ error: 'unavailable' }, 404));
      if (result.section === 'source') scoped?.trace.inspected(result.data.status);
      const stillAuthorized =
        scoped !== undefined || (await this.currentSignedIn(request, authorized));
      return this.observe(scoped, 'inspector', () =>
        stillAuthorized ? this.json(result) : this.json({ error: 'unavailable' }, 404),
      );
    } catch (error) {
      return this.observe(scoped, 'inspector', () => this.failure(error), error);
    }
  }

  private static usesScopedProjection(input: unknown): boolean {
    return (
      typeof input === 'object' &&
      input !== null &&
      'schemaVersion' in input &&
      input.schemaVersion === scopedProjectionVersion
    );
  }

  private static comparisonSelection(
    params: URLSearchParams,
  ): SirComparisonSide | undefined | null {
    const pairIds = params.getAll('pairId');
    const sides = params.getAll('side');
    if (pairIds.length === 0 && sides.length === 0) return undefined;
    if (pairIds.length !== 1 || sides.length !== 1) return null;
    const comparison = sirComparisonSide.safeParse({ pairId: pairIds[0], side: sides[0] });
    return comparison.success ? comparison.data : null;
  }

  private static scoped(
    request: Request,
    authorized: NonNullable<Awaited<ReturnType<typeof SirReadEndpoint.authorized>>>,
  ): ScopedHttpRead | undefined {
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

  private static observe(
    scoped: ScopedHttpRead | undefined,
    route: 'initial' | 'projection' | 'inspector' | 'comparison',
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

  private static async input(request: Request, control?: StructureReadControl): Promise<unknown> {
    if (control === undefined) return await request.json();
    if (Number(request.headers.get('content-length')) > maxScopedRequestBytes)
      throw new BodyByteLimitError();
    const bytes = await BoundedBody.read(request.body, maxScopedRequestBytes, control.signal).catch(
      (error: unknown) => {
        // A disconnected transport can reject its pending read before it reports cancellation.
        control.charge('bytes', 0);
        throw error;
      },
    );
    control.charge('bytes', bytes.byteLength);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  private static dependencyRead(
    request: Request,
    authorized: NonNullable<Awaited<ReturnType<typeof SirReadEndpoint.authorized>>>,
  ): DependencyReadGrant {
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

  private static async currentSignedIn(
    request: Request,
    previous: NonNullable<Awaited<ReturnType<typeof SirReadEndpoint.authorized>>>,
  ): Promise<boolean> {
    if (previous.guest) return false;
    const current = await this.authorized(request, previous.grant.workspaceId, false);
    return (
      current?.guest === false &&
      current.grant.repositoryId === previous.grant.repositoryId &&
      current.grant.sessionId === previous.grant.sessionId &&
      current.grant.userId === previous.grant.userId
    );
  }

  private static async authorized(request: Request, workspaceId: string, allowGuest = true) {
    const started = performance.now();
    const services = await createWorkspaceRequestServices(request.headers);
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

  private static failure(error: unknown): NextResponse {
    if (error instanceof BodyByteLimitError) return this.json({ error: 'request-too-large' }, 413);
    if (error instanceof StructureReadError) {
      switch (error.reason) {
        case 'unknown-context':
        case 'unsupported-context':
        case 'incompatible-contexts':
          return this.json({ error: error.reason }, 422);
        case 'reader-limit':
          return this.json({ error: 'reader-limit' }, 422);
        case 'cancelled':
          return this.json({ error: 'reader-cancelled' }, 503);
        case 'deadline':
          return this.json({ error: 'reader-deadline' }, 503);
        case 'storage-failure':
          return this.json({ error: 'reader-unavailable' }, 503);
        case 'invalid-selection':
          return this.json({ error: 'unsupported-selection' }, 422);
        case 'outside-pilot':
        case 'unavailable':
          return this.json({ error: 'unavailable' }, 404);
      }
    }
    if (
      error instanceof DOMException &&
      (error.name === 'AbortError' || error.name === 'TimeoutError')
    )
      return this.json({ error: 'unavailable' }, 404);
    if (
      error instanceof SyntaxError ||
      (error instanceof ProjectionWireError && error.boundary === 'request')
    ) {
      return this.json({ error: 'invalid-query' }, 400);
    }
    if (error instanceof EvidenceVerificationError) return this.json({ error: 'unavailable' }, 404);
    if (error instanceof ProjectionScopeError)
      return this.json({ error: 'unsupported-selection' }, 422);
    throw error;
  }

  private static json(body: unknown, status = 200): NextResponse {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
