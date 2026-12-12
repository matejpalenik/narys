import type { NextResponse } from 'next/server';

import { WorkspacePublicationController } from '@/feature/architecture/api/controllers/workspace-publication.controller';
import { WorkspacePublicationSettings } from '@/feature/architecture/application/workspace-publication-settings';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkspaceParams = { readonly params: Promise<{ readonly workspaceId: string }> };

class PublicationRoute {
  private constructor() {}

  /** Wires request-scoped authorization and the publication application service. */
  public static async controller(headers: Headers): Promise<WorkspacePublicationController> {
    const services = await createWorkspaceRequestServices(headers);
    const settings = new WorkspacePublicationSettings(
      services.publicationSettings,
      services.publication,
      { scopedReadsEnabled: services.canonicalReads.scopedStructureEnabled },
    );
    return new WorkspacePublicationController(
      {
        workspaceId: services.workspaceId,
        repositoryId: services.repositoryId,
        targetSaved: services.targetSaved,
        sessionId: services.session?.sessionId,
        configuredUrl: services.environment.BETTER_AUTH_URL,
      },
      services.access,
      settings,
    );
  }
}

/** Returns the current publication setting and its generation to a maintainer. */
export async function GET(request: Request, context: WorkspaceParams): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  const controller = await PublicationRoute.controller(request.headers);
  return controller.get(workspaceId, request.signal);
}

/** Opts in only after checking current public GitHub visibility and maintainer authorization. */
export async function PATCH(request: Request, context: WorkspaceParams): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  const controller = await PublicationRoute.controller(request.headers);
  return controller.patch(workspaceId, request);
}
