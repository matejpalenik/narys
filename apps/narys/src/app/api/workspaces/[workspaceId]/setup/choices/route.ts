import { NextResponse } from 'next/server';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { repositorySelectionId } from '@narys/shared/architecture/repository-selection-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns the authorized repositories or the branches for one authorized repository. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const services = await createWorkspaceRequestServices(request.headers);
  const { session, installationId } = services;
  if (
    session === undefined ||
    workspaceId !== services.workspaceId ||
    !services.usesRepositoryPicker ||
    services.targetSaved ||
    installationId === undefined ||
    !(await services.access.canSelectRepository(workspaceId, session.sessionId))
  )
    return privateJson({}, 404);

  const repositoryId = new URL(request.url).searchParams.get('repositoryId');
  const selected =
    repositoryId === null ? undefined : repositorySelectionId.safeParse(repositoryId);
  if (selected !== undefined && !selected.success) return privateJson({}, 400);

  try {
    const repositories = await services.repository.listRepositoryChoices(
      installationId,
      request.signal,
    );
    if (!(await services.access.canSelectRepository(workspaceId, session.sessionId)))
      return privateJson({}, 404);
    if (selected === undefined) return privateJson({ repositories });
    if (!repositories.some((choice) => choice.repositoryId === selected.data))
      return privateJson({}, 404);

    const branches = await services.repository.listBranchChoices(selected.data, request.signal);
    if (!(await services.access.canSelectRepository(workspaceId, session.sessionId)))
      return privateJson({}, 404);
    return privateJson({ branches });
  } catch {
    return privateJson({}, 503);
  }
}

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
