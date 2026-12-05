import { NextResponse } from 'next/server';
import { createWorkspaceRequestServices } from '../../architecture/infrastructure/runtime/workspace-runtime';
import { PinnedFilesRequestSchema } from '../../architecture/repository-files-contract';
import { ProjectionScopeError } from '../application/projection/sir-projection';
import type { DependencyReadGrant } from '../application/projection/sir-workspace-reads';
import { EvidenceVerificationError } from '../domain/source-evidence';
import { ProjectionWireError } from '../infrastructure/serialization/projection-wire';

/** Serves the pinned projection and inspector contracts through current workspace authorization. */
export class SirReadEndpoint {
  private constructor() {}

  /** Materializes a projection from an immutable, authorized SIR snapshot. */
  static async project(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    try {
      const input: unknown = await request.json();
      const projection = services.canonicalWire.projectionRequest(input);
      const scene = await services.canonicalReads.project(
        grant,
        projection,
        this.dependencyRead(request, authorized),
      );
      if (projection.scope.anchor.kind === 'workspace-index') {
        const current = await this.authorized(request, workspaceId);
        if (current?.grant.repositoryId !== grant.repositoryId)
          return this.json({ error: 'unavailable' }, 404);
      }
      return scene === undefined ? this.json({ error: 'unavailable' }, 404) : this.json(scene);
    } catch (error) {
      return this.failure(error);
    }
  }

  /** Gives the projection frontend an authorized scene on the active canonical model. */
  static async initial(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const snapshotId = new URL(request.url).searchParams.get('snapshotId');
    if (snapshotId !== null && !/^urn:narys:sir:snapshot:[a-f0-9]{64}$/.test(snapshotId))
      return this.json({ error: 'invalid-query' }, 400);
    try {
      const { services, grant } = authorized;
      const scene = await services.canonicalReads.initial(
        grant,
        snapshotId ?? undefined,
        this.dependencyRead(request, authorized),
      );
      if (scene !== undefined) {
        if (scene.request.scope.anchor.kind === 'workspace-index') {
          const current = await this.authorized(request, workspaceId);
          if (current?.grant.repositoryId !== grant.repositoryId)
            return this.json({ error: 'unavailable' }, 404);
        }
        return this.json(scene);
      }
      if (snapshotId === null && services.targetSaved) {
        const status = services.canonicalReads.initialStatus(grant);
        if (status === 'queued') return this.json({ status: 'pending' }, 202);
        if (status === 'failed') return this.json({ error: 'analysis-unavailable' }, 409);
      }
      return this.json({ error: 'unavailable' }, 404);
    } catch (error) {
      return this.failure(error);
    }
  }

  /** Returns canonical branch interval comparisons under the current workspace grant. */
  static async comparisons(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const comparisons = authorized.services.canonicalReads.comparisons(authorized.grant);
    return comparisons === undefined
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
    const page = await authorized.services.files(authorized.grant, input.data);
    if (page === undefined) return this.json({ error: 'unavailable' }, 404);
    const current = await this.authorized(request, workspaceId);
    return current?.grant.repositoryId === authorized.grant.repositoryId
      ? this.json(page)
      : this.json({ error: 'unavailable' }, 404);
  }

  /** Inspects a server-issued scene and reads exact source only for an authorized citation. */
  static async inspect(request: Request, workspaceId: string): Promise<NextResponse> {
    const authorized = await this.authorized(request, workspaceId);
    if (authorized === undefined) return this.json({ error: 'unavailable' }, 404);
    const { services, grant } = authorized;
    try {
      const input: unknown = await request.json();
      const inspection = services.canonicalWire.inspectorRequest(input);
      const result = await services.canonicalReads.inspect(
        grant,
        inspection,
        (location) =>
          services.repository.readEvidenceAt({
            repositoryId: location.repositoryIdentifier,
            revision: location.revisionIdentifier,
            path: location.path,
            signal: request.signal,
          }),
        this.dependencyRead(request, authorized),
      );
      if (result === undefined || (await this.authorized(request, workspaceId)) === undefined)
        return this.json({ error: 'unavailable' }, 404);
      return this.json(result);
    } catch (error) {
      return this.failure(error);
    }
  }

  private static dependencyRead(
    request: Request,
    authorized: NonNullable<Awaited<ReturnType<typeof SirReadEndpoint.authorized>>>,
  ): DependencyReadGrant {
    return async (origin) => {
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

  private static async authorized(request: Request, workspaceId: string) {
    const services = await createWorkspaceRequestServices(request.headers);
    if (services.workspaceId !== workspaceId || services.repositoryId === undefined)
      return undefined;
    const access = await services.access.authorize({
      workspaceId,
      repositoryId: services.repositoryId,
      sessionId: services.session?.sessionId ?? null,
      permission: 'read',
      signal: request.signal,
    });
    return access.kind === 'allow' ? { services, grant: access.grant } : undefined;
  }

  private static failure(error: unknown): NextResponse {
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
