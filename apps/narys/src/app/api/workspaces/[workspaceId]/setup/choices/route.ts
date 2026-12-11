import type { NextResponse } from 'next/server';

import { WorkspaceSetupChoicesController } from '@/feature/architecture/api/controllers/workspace-setup-choices.controller';
import { WorkspaceSetupChoices } from '@/feature/architecture/application/workspace-setup-choices';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns the authorized repositories or the branches for one authorized repository. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  const services = await createWorkspaceRequestServices(request.headers);
  const choices = new WorkspaceSetupChoices(
    {
      workspaceId: services.workspaceId,
      installationId: services.installationId,
      sessionId: services.session?.sessionId,
      usesRepositoryPicker: services.usesRepositoryPicker,
      targetSaved: services.targetSaved,
    },
    services.access,
    services.repository,
  );
  return new WorkspaceSetupChoicesController(choices).get(workspaceId, request);
}
