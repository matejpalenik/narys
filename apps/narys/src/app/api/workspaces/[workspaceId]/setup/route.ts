import type { NextResponse } from 'next/server';

import { WorkspaceSetupController } from '@/feature/architecture/api/controllers/workspace-setup.controller';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Queues one private workspace setup after same-origin and maintainer authorization. */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const services = await createWorkspaceRequestServices(request.headers);
  const controller = new WorkspaceSetupController(services.commands, {
    configuredUrl: services.environment.BETTER_AUTH_URL,
    workspaceId: services.workspaceId,
    repositoryId: services.repositoryId,
    branch: services.branch,
    usesRepositoryPicker: services.usesRepositoryPicker,
    sessionId: services.session?.sessionId ?? null,
  });
  return controller.post(request, context.params);
}
